function generateId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseTags(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    return JSON.parse(raw || "[]");
  } catch {
    return [];
  }
}

async function fetchEnrichedEvent(DB, eventId) {
  const event = await DB.prepare("SELECT * FROM events WHERE id = ?").bind(eventId).first();
  if (!event) return null;

  let presentations = [];
  let sponsors = [];

  try {
    const presRes = await DB.prepare(
      "SELECT * FROM presentations WHERE event_id = ? ORDER BY sort_order ASC, created_at ASC"
    ).bind(eventId).all();
    presentations = (presRes.results || []).map((p) => ({
      ...p,
      tags: parseTags(p.tags),
    }));
  } catch {
    // Migration may not have been applied yet
  }

  try {
    const sponRes = await DB.prepare(
      `SELECT s.*, es.sort_order
       FROM sponsors s
       INNER JOIN event_sponsors es ON es.sponsor_id = s.id
       WHERE es.event_id = ?
       ORDER BY es.sort_order ASC, s.name ASC`
    ).bind(eventId).all();
    sponsors = sponRes.results || [];
  } catch {
    // Migration may not have been applied yet
  }

  return { ...event, presentations, sponsors };
}

async function syncEventSponsors(DB, eventId, sponsorIds) {
  await DB.prepare("DELETE FROM event_sponsors WHERE event_id = ?").bind(eventId).run();
  for (let i = 0; i < sponsorIds.length; i++) {
    const sponsorId = sponsorIds[i];
    if (!sponsorId) continue;
    await DB.prepare(
      "INSERT OR IGNORE INTO event_sponsors (event_id, sponsor_id, sort_order) VALUES (?, ?, ?)"
    ).bind(eventId, sponsorId, i).run();
  }
}

async function syncEventPresentations(DB, eventId, eventTitle, eventDate, items) {
  const existingRes = await DB.prepare(
    "SELECT id FROM presentations WHERE event_id = ?"
  ).bind(eventId).all();
  const existingIds = new Set((existingRes.results || []).map((r) => r.id));
  const keptIds = new Set();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || !item.title || !item.title.trim()) continue;
    const tagsJson = JSON.stringify(Array.isArray(item.tags) ? item.tags : []);

    if (item.id && existingIds.has(item.id)) {
      keptIds.add(item.id);
      await DB.prepare(
        `UPDATE presentations
         SET title=?, speaker=?, linkedin=?, date=?, event=?, event_id=?, sort_order=?,
             description=?, slides=?, video=?, image=?, tags=?, updated_at=datetime('now')
         WHERE id=?`
      ).bind(
        item.title.trim(),
        (item.speaker || "").trim(),
        item.linkedin || null,
        eventDate,
        eventTitle,
        eventId,
        i,
        item.description || null,
        item.slides || null,
        item.video || null,
        item.image || null,
        tagsJson,
        item.id
      ).run();
    } else {
      const presId = generateId();
      keptIds.add(presId);
      await DB.prepare(
        `INSERT INTO presentations
         (id, title, speaker, linkedin, date, event, event_id, sort_order, description, slides, video, image, tags)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        presId,
        item.title.trim(),
        (item.speaker || "").trim(),
        item.linkedin || null,
        eventDate,
        eventTitle,
        eventId,
        i,
        item.description || null,
        item.slides || null,
        item.video || null,
        item.image || null,
        tagsJson
      ).run();
    }
  }

  for (const oldId of existingIds) {
    if (!keptIds.has(oldId)) {
      await DB.prepare("DELETE FROM presentations WHERE id = ?").bind(oldId).run();
    }
  }
}

export async function onRequestGet(context) {
  const { DB } = context.env;
  const { results: events } = await DB.prepare(
    "SELECT * FROM events ORDER BY date DESC"
  ).all();

  const presByEvent = new Map();
  const sponsorsByEvent = new Map();
  const rsvpCountByEvent = new Map();

  try {
    const { results: presRows } = await DB.prepare(
      "SELECT * FROM presentations WHERE event_id IS NOT NULL ORDER BY sort_order ASC, created_at ASC"
    ).all();
    for (const p of presRows || []) {
      const list = presByEvent.get(p.event_id) || [];
      list.push({ ...p, tags: parseTags(p.tags) });
      presByEvent.set(p.event_id, list);
    }
  } catch {
    // Gracefully handle pre-migration schema
  }

  try {
    const { results: sponRows } = await DB.prepare(
      `SELECT es.event_id, es.sort_order, s.id, s.name, s.logo, s.summary, s.url, s.is_annual
       FROM event_sponsors es
       INNER JOIN sponsors s ON s.id = es.sponsor_id
       ORDER BY es.sort_order ASC, s.name ASC`
    ).all();
    for (const s of sponRows || []) {
      const { event_id, ...sponsorData } = s;
      const list = sponsorsByEvent.get(event_id) || [];
      list.push(sponsorData);
      sponsorsByEvent.set(event_id, list);
    }
  } catch {
    // Gracefully handle pre-migration schema
  }

  try {
    const { results: rsvpRows } = await DB.prepare(
      "SELECT event_id, COUNT(*) AS cnt FROM rsvps GROUP BY event_id"
    ).all();
    for (const r of rsvpRows || []) {
      rsvpCountByEvent.set(r.event_id, r.cnt);
    }
  } catch {
    // Gracefully handle pre-migration schema
  }

  const enriched = (events || []).map((ev) => ({
    ...ev,
    presentations: presByEvent.get(ev.id) || [],
    sponsors: sponsorsByEvent.get(ev.id) || [],
    rsvp_count: rsvpCountByEvent.get(ev.id) || 0,
  }));

  return Response.json(enriched);
}

export async function onRequestPost(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  const id = generateId();

  await DB.prepare(
    `INSERT INTO events (id, title, date, end_date, start_time, end_time, location, type, description, url, image, cpe_credits, parking_info, rsvp_enabled, is_external, host_org)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    body.title,
    body.date,
    body.endDate || body.end_date || null,
    body.startTime || body.start_time,
    body.endTime || body.end_time,
    body.location,
    body.type,
    body.description || null,
    body.url || null,
    body.image || null,
    body.cpeCredits || body.cpe_credits || null,
    body.parkingInfo || body.parking_info || null,
    body.rsvpEnabled === false || body.rsvp_enabled === 0 ? 0 : 1,
    body.isExternal || body.is_external ? 1 : 0,
    body.hostOrg || body.host_org || null
  ).run();

  if (Array.isArray(body.sponsorIds)) {
    await syncEventSponsors(DB, id, body.sponsorIds);
  }

  if (Array.isArray(body.presentations)) {
    await syncEventPresentations(DB, id, body.title, body.date, body.presentations);
  }

  if (body.autoPostUpdate) {
    try {
      const updateId = generateId();
      const today = new Date().toISOString().slice(0, 10);
      const isExt = Boolean(body.isExternal || body.is_external);
      const hostOrg = (body.hostOrg || body.host_org || "").trim();
      const st = body.startTime || body.start_time || "";
      const et = body.endTime || body.end_time || "";
      const timeRange = st && et ? `${st} - ${et}` : st;
      const summary = (body.description || "").trim();
      const intro = isExt && hostOrg
        ? `Community event hosted by ${hostOrg} on ${body.date}${timeRange ? ` (${timeRange})` : ""} at ${body.location}.`
        : `Scheduled for ${body.date}${timeRange ? ` (${timeRange})` : ""} at ${body.location}.`;
      const updateBody = summary ? `${intro} ${summary}` : intro;
      const linkUrl = isExt && body.url ? body.url : "/events/";
      const linkText = isExt ? "Event Details" : "View Event & RSVP";

      await DB.prepare(
        `INSERT INTO updates (id, title, body, date, level, pinned, link_url, link_text)
         VALUES (?, ?, ?, ?, 'general', 0, ?, ?)`
      ).bind(
        updateId,
        body.title,
        updateBody,
        today,
        linkUrl,
        linkText
      ).run();
    } catch {
      // Gracefully skip if updates table is not yet migrated
    }
  }

  const event = await fetchEnrichedEvent(DB, id);
  return Response.json(event, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare(
    `UPDATE events
     SET title=?, date=?, end_date=?, start_time=?, end_time=?, location=?, type=?, description=?, url=?, image=?, cpe_credits=?, parking_info=?, rsvp_enabled=?, is_external=?, host_org=?, updated_at=datetime('now')
     WHERE id=?`
  ).bind(
    body.title,
    body.date,
    body.endDate || body.end_date || null,
    body.startTime || body.start_time,
    body.endTime || body.end_time,
    body.location,
    body.type,
    body.description || null,
    body.url || null,
    body.image || null,
    body.cpeCredits || body.cpe_credits || null,
    body.parkingInfo || body.parking_info || null,
    body.rsvpEnabled === false || body.rsvp_enabled === 0 ? 0 : 1,
    body.isExternal || body.is_external ? 1 : 0,
    body.hostOrg || body.host_org || null,
    body.id
  ).run();

  if (Array.isArray(body.sponsorIds)) {
    await syncEventSponsors(DB, body.id, body.sponsorIds);
  }

  if (Array.isArray(body.presentations)) {
    await syncEventPresentations(DB, body.id, body.title, body.date, body.presentations);
  } else {
    // Keep linked presentations' date & event title in sync when editing event metadata
    try {
      await DB.prepare(
        "UPDATE presentations SET event=?, date=?, updated_at=datetime('now') WHERE event_id=?"
      ).bind(body.title, body.date, body.id).run();
    } catch {
      // Pre-migration fallback
    }
  }

  const event = await fetchEnrichedEvent(DB, body.id);
  return Response.json(event);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  try {
    await DB.prepare("DELETE FROM event_sponsors WHERE event_id = ?").bind(id).run();
    await DB.prepare("UPDATE presentations SET event_id = NULL WHERE event_id = ?").bind(id).run();
  } catch {
    // Pre-migration fallback
  }

  await DB.prepare("DELETE FROM events WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
