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

export async function onRequestGet(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const eventId = url.searchParams.get("event_id");
  // ?all=1 (admin-only, enforced in _middleware.js) includes hidden resources.
  const visible = url.searchParams.get("all") === "1"
    ? "1 = 1"
    : "hidden = 0 AND (event_id IS NULL OR event_id IN (SELECT id FROM events WHERE hidden = 0))";

  let results;
  if (eventId) {
    const res = await DB.prepare(
      `SELECT * FROM presentations WHERE event_id = ? AND ${visible} ORDER BY sort_order ASC, created_at ASC`
    ).bind(eventId).all();
    results = res.results;
  } else {
    const res = await DB.prepare(
      `SELECT * FROM presentations WHERE ${visible} ORDER BY date DESC, sort_order ASC`
    ).all();
    results = res.results;
  }

  return Response.json(
    (results || []).map((r) => ({ ...r, tags: parseTags(r.tags) }))
  );
}

const hiddenValue = (body) => body.hidden == null ? null : (body.hidden === true || body.hidden === 1 ? 1 : 0);
const validHidden = (body) => body.hidden == null || [true, false, 0, 1].includes(body.hidden);

const roleText = (v) => (typeof v === "string" ? v.trim() || null : null);

export async function onRequestPost(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!validHidden(body)) return Response.json({ error: "Invalid hidden value." }, { status: 400 });
  const id = generateId();
  const eventId = body.eventId || body.event_id || null;
  const sortOrder = Number.isFinite(body.sortOrder)
    ? body.sortOrder
    : Number.isFinite(body.sort_order)
      ? body.sort_order
      : 0;

  await DB.prepare(
    `INSERT INTO presentations (id, title, speaker, speaker_role, linkedin, date, event, event_id, sort_order, description, slides, video, image, tags, hidden)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    body.title,
    body.speaker || "",
    roleText(body.speakerRole) ?? null,
    body.linkedin || null,
    body.date,
    body.event,
    eventId,
    sortOrder,
    body.description || null,
    body.slides || null,
    body.video || null,
    body.image || null,
    JSON.stringify(body.tags || []),
    hiddenValue(body) ?? 0
  ).run();

  const pres = await DB.prepare("SELECT * FROM presentations WHERE id = ?").bind(id).first();
  return Response.json({ ...pres, tags: parseTags(pres.tags) }, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!validHidden(body)) return Response.json({ error: "Invalid hidden value." }, { status: 400 });
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  const hasEventId = body.eventId !== undefined || body.event_id !== undefined;
  const eventId = body.eventId !== undefined ? (body.eventId || null) : (body.event_id || null);
  const sortOrder = Number.isFinite(body.sortOrder)
    ? body.sortOrder
    : Number.isFinite(body.sort_order)
      ? body.sort_order
      : 0;

  await DB.prepare(
    `UPDATE presentations
     SET title=?, speaker=?, speaker_role=CASE WHEN ? THEN ? ELSE speaker_role END, linkedin=?, date=?, event=?,
         hidden=COALESCE(?, CASE WHEN ? AND event_id IS NOT ? AND EXISTS (SELECT 1 FROM events WHERE events.id = presentations.event_id AND events.hidden = 1) THEN 1 ELSE hidden END),
         event_id=CASE WHEN ? THEN ? ELSE event_id END,
         sort_order=?, description=?, slides=?, video=?, image=?, tags=?, updated_at=datetime('now')
     WHERE id=?`
  ).bind(
    body.title,
    body.speaker || "",
    // Only change the speaker title when the form sent one
    body.speakerRole !== undefined ? 1 : 0,
    roleText(body.speakerRole) ?? null,
    body.linkedin || null,
    body.date,
    body.event,
    hiddenValue(body),
    hasEventId ? 1 : 0,
    eventId,
    hasEventId ? 1 : 0,
    eventId,
    sortOrder,
    body.description || null,
    body.slides || null,
    body.video || null,
    body.image || null,
    JSON.stringify(body.tags || []),
    body.id
  ).run();

  const pres = await DB.prepare("SELECT * FROM presentations WHERE id = ?").bind(body.id).first();
  return Response.json({ ...pres, tags: parseTags(pres.tags) });
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM presentations WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
