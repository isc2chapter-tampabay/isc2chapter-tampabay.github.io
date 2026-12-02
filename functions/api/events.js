import { postEventToDiscord } from "../_lib/discord.js";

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

// null means "not provided", so updates leave the stored value unchanged
function hiddenValue(body) {
  return body.hidden == null ? null : body.hidden ? 1 : 0;
}

// start_time, end_time and location are NOT NULL; stubs may not have them yet
function orTba(value) {
  return (typeof value === "string" && value.trim()) || "TBA";
}

const flag = (v) => (typeof v === "boolean" ? (v ? 1 : 0) : undefined);
const optionalText = (v) => (v === null ? null : typeof v === "string" ? v.trim() || null : undefined);
const requiredText = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const time = (v) =>
  typeof v === "string" && /^((0?[1-9]|1[0-2]):[0-5]\d (AM|PM)|TBA)$/.test(v.trim()) ? v.trim() : undefined;

// Fields that can be changed in bulk. Each returns undefined for an invalid value.
const BULK_FIELDS = {
  hidden: flag,
  type: (v) => (["chapter", "community", "holiday"].includes(v) ? v : undefined),
  is_external: flag,
  rsvp_enabled: flag,
  host_org: optionalText,
  cost: optionalText,
  location: requiredText,
  start_time: time,
  end_time: time,
  cpe_credits: optionalText,
  members_only: flag,
  show_on_home: flag,
  food: optionalText,
  parking_info: optionalText,
};
const MAX_BULK = 200;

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
         SET title=?, speaker=?, speaker_role=CASE WHEN ? THEN ? ELSE speaker_role END, linkedin=?, date=?, event=?, event_id=?, sort_order=?,
             description=?, slides=?, video=?, image=?, tags=?, updated_at=datetime('now')
         WHERE id=?`
      ).bind(
        item.title.trim(),
        (item.speaker || "").trim(),
        item.speakerRole !== undefined ? 1 : 0,
        optionalText(item.speakerRole) ?? null,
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
         (id, title, speaker, speaker_role, linkedin, date, event, event_id, sort_order, description, slides, video, image, tags)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        presId,
        item.title.trim(),
        (item.speaker || "").trim(),
        optionalText(item.speakerRole) ?? null,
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

// Posts to Discord only when the admin ticked "Post to Discord" on this save.
// The saved row decides visibility, so a hidden event is never announced.
async function withDiscord(context, body, event) {
  if (!body.postToDiscord || !event) return event;
  const origin = new URL(context.request.url).origin;
  const publicEvent = { ...event, presentations: (event.presentations || []).filter((item) => !item.hidden) };
  return { ...event, discord: await postEventToDiscord(context.env, publicEvent, origin) };
}

export async function onRequestGet(context) {
  try {
    return await readEvents(context);
  } catch {
    return Response.json({ error: "Content is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

async function readEvents(context) {
  const { DB } = context.env;
  // ?all=1 (admin-only, enforced in _middleware.js) includes hidden events
  const includeHidden = new URL(context.request.url).searchParams.get("all") === "1";
  const { results: events } = await DB.prepare(
    `SELECT * FROM events ${includeHidden ? "" : "WHERE hidden = 0"} ORDER BY date DESC`
  ).all();

  const presByEvent = new Map();
  const sponsorsByEvent = new Map();
  const rsvpCountByEvent = new Map();

  {
    const { results: presRows } = await DB.prepare(
      `SELECT * FROM presentations WHERE event_id IS NOT NULL ${includeHidden ? "" : "AND hidden = 0 AND event_id IN (SELECT id FROM events WHERE hidden = 0)"} ORDER BY sort_order ASC, created_at ASC`
    ).all();
    for (const p of presRows || []) {
      const list = presByEvent.get(p.event_id) || [];
      list.push({ ...p, tags: parseTags(p.tags) });
      presByEvent.set(p.event_id, list);
    }
  }

  {
    const { results: sponRows } = await DB.prepare(
      `SELECT es.event_id, es.sort_order, s.*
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
  }

  {
    const { results: rsvpRows } = await DB.prepare(
      "SELECT event_id, COUNT(*) AS cnt FROM rsvps GROUP BY event_id"
    ).all();
    for (const r of rsvpRows || []) {
      rsvpCountByEvent.set(r.event_id, r.cnt);
    }
  }

  const enriched = (events || []).map((ev) => ({
    ...ev,
    presentations: presByEvent.get(ev.id) || [],
    sponsors: sponsorsByEvent.get(ev.id) || [],
    rsvp_count: rsvpCountByEvent.get(ev.id) || 0,
  }));

  return Response.json(enriched);
}

// Adds a News & Updates post announcing the event
async function postNewsUpdate(DB, body, eventId) {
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
    const linkUrl = isExt ? (body.url || "/events/community/") : "/events/";
    const linkText = isExt ? "Event Details" : "View Event & RSVP";

    await DB.prepare(
      `INSERT INTO updates (id, title, body, date, level, pinned, link_url, link_text, event_id)
       VALUES (?, ?, ?, ?, 'general', 0, ?, ?, ?)`
    ).bind(
      updateId,
      body.title,
      updateBody,
      today,
      linkUrl,
      linkText,
      eventId
    ).run();
  } catch {
    // Gracefully skip if updates table is not yet migrated
  }
}

// Returns an error message for a save the site could not display sensibly, or ""
function eventError(body) {
  if (!requiredText(body.title)) return "Title is required.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ""))) return "Start date is required.";
  const end = body.endDate || body.end_date;
  if (end && end < body.date) return "End date is before the start date.";
  const times = [["start time", body.startTime || body.start_time], ["end time", body.endTime || body.end_time]];
  for (const [label, raw] of times) {
    if (time(orTba(raw)) === undefined) return `Invalid ${label}. Use a time like 10:00 AM, or TBA.`;
  }
  return "";
}

export async function onRequestPost(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  const invalid = eventError(body);
  if (invalid) return Response.json({ error: invalid }, { status: 400 });
  const id = generateId();

  await DB.prepare(
    `INSERT INTO events (id, title, date, end_date, start_time, end_time, location, type, description, url, image, cpe_credits, parking_info, rsvp_enabled, is_external, host_org, cost, register_url, hidden, members_only, food, show_on_home)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    body.title,
    body.date,
    body.endDate || body.end_date || null,
    orTba(body.startTime || body.start_time),
    orTba(body.endTime || body.end_time),
    orTba(body.location),
    body.type,
    body.description || null,
    body.url || null,
    body.image || null,
    body.cpeCredits || body.cpe_credits || null,
    body.parkingInfo || body.parking_info || null,
    body.rsvpEnabled === false || body.rsvp_enabled === 0 ? 0 : 1,
    body.isExternal || body.is_external ? 1 : 0,
    body.hostOrg || body.host_org || null,
    body.cost || null,
    body.registerUrl || body.register_url || null,
    hiddenValue(body) ?? 0,
    body.membersOnly ? 1 : 0,
    optionalText(body.food) ?? null,
    body.showOnHome ? 1 : 0
  ).run();

  if (Array.isArray(body.sponsorIds)) {
    await syncEventSponsors(DB, id, body.sponsorIds);
  }

  if (Array.isArray(body.presentations)) {
    await syncEventPresentations(DB, id, body.title, body.date, body.presentations);
  }

  // Never announce an event that is still hidden
  if (body.autoPostUpdate && !hiddenValue(body)) await postNewsUpdate(DB, body, id);

  const event = await fetchEnrichedEvent(DB, id);
  return Response.json(await withDiscord(context, body, event), { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });
  const invalid = eventError(body);
  if (invalid) return Response.json({ error: invalid }, { status: 400 });
  const before = await DB.prepare("SELECT hidden FROM events WHERE id = ?").bind(body.id).first();
  if (!before) return Response.json({ error: "Event not found." }, { status: 404 });
  const registerUrl = body.registerUrl !== undefined ? body.registerUrl : body.register_url;

  await DB.prepare(
    `UPDATE events
     SET title=?, date=?, end_date=?, start_time=?, end_time=?, location=?, type=?, description=?, url=?, image=?, cpe_credits=?, parking_info=?, rsvp_enabled=?, is_external=?, host_org=?,
         cost=CASE WHEN ? THEN ? ELSE cost END,
         register_url=CASE WHEN ? THEN ? ELSE register_url END,
         hidden=COALESCE(?, hidden),
         members_only=COALESCE(?, members_only),
         show_on_home=COALESCE(?, show_on_home),
         food=CASE WHEN ? THEN ? ELSE food END,
         updated_at=datetime('now')
     WHERE id=?`
  ).bind(
    body.title,
    body.date,
    body.endDate || body.end_date || null,
    orTba(body.startTime || body.start_time),
    orTba(body.endTime || body.end_time),
    orTba(body.location),
    body.type,
    body.description || null,
    body.url || null,
    body.image || null,
    body.cpeCredits || body.cpe_credits || null,
    body.parkingInfo || body.parking_info || null,
    body.rsvpEnabled === false || body.rsvp_enabled === 0 ? 0 : 1,
    body.isExternal || body.is_external ? 1 : 0,
    body.hostOrg || body.host_org || null,
    // Only touch these when provided, so an older cached admin page cannot erase them
    body.cost !== undefined ? 1 : 0,
    body.cost || null,
    registerUrl !== undefined ? 1 : 0,
    registerUrl || null,
    hiddenValue(body),
    typeof body.membersOnly === "boolean" ? (body.membersOnly ? 1 : 0) : null,
    typeof body.showOnHome === "boolean" ? (body.showOnHome ? 1 : 0) : null,
    body.food !== undefined ? 1 : 0,
    optionalText(body.food) ?? null,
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

  // Publishing a draft can announce it, but an already public event is never re-announced
  if (body.autoPostUpdate && before.hidden && hiddenValue(body) === 0) await postNewsUpdate(DB, body, body.id);

  const event = await fetchEnrichedEvent(DB, body.id);
  return Response.json(await withDiscord(context, body, event));
}

// Bulk update: { ids: [...], changes: { hidden: true, cost: "Free", ... } }
export async function onRequestPatch(context) {
  const { DB } = context.env;

  let body;
  try {
    body = await context.request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids)] : [];
  if (!ids.length || ids.length > MAX_BULK || !ids.every((id) => typeof id === "string" && id)) {
    return Response.json({ error: `Select between 1 and ${MAX_BULK} events.` }, { status: 400 });
  }

  const entries = Object.entries(body.changes || {});
  if (!entries.length) return Response.json({ error: "No changes given." }, { status: 400 });

  const columns = [];
  const values = [];
  for (const [field, raw] of entries) {
    if (!Object.hasOwn(BULK_FIELDS, field)) {
      return Response.json({ error: `"${field}" cannot be edited in bulk.` }, { status: 400 });
    }
    const value = BULK_FIELDS[field](raw);
    if (value === undefined) {
      return Response.json({ error: `Invalid ${field.replace(/_/g, " ")}.${field.endsWith("_time") ? " Use a time like 5:00 PM, or TBA." : ""}` }, { status: 400 });
    }
    columns.push(`${field}=?`);
    values.push(value);
  }

  // batch() is a transaction: either every event is updated or none are
  const stmt = DB.prepare(
    `UPDATE events SET ${columns.join(", ")}, updated_at=datetime('now') WHERE id=?`
  );
  const results = await DB.batch(ids.map((id) => stmt.bind(...values, id)));
  const updated = results.reduce((n, r) => n + (r.meta?.changes || 0), 0);
  return Response.json({ updated });
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  // Preserve draft privacy before detaching resources. The batch is atomic.
  await DB.batch([
    DB.prepare("DELETE FROM event_sponsors WHERE event_id = ?").bind(id),
    DB.prepare(`UPDATE presentations
      SET hidden = CASE WHEN hidden = 1 OR EXISTS (SELECT 1 FROM events WHERE id = ? AND hidden = 1) THEN 1 ELSE 0 END,
          event_id = NULL, updated_at = datetime('now')
      WHERE event_id = ?`).bind(id, id),
    DB.prepare("DELETE FROM events WHERE id = ?").bind(id),
  ]);
  return Response.json({ deleted: true });
}
