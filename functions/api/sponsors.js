function generateId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// null means "not provided", so updates leave the stored value unchanged
function showNameValue(body) {
  const value = body.showName ?? body.show_name;
  return value == null ? null : value ? 1 : 0;
}

export async function onRequestGet(context) {
  const { DB } = context.env;
  try {
    const { results } = await DB.prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM event_sponsors es WHERE es.sponsor_id = s.id) AS event_count
       FROM sponsors s
       ORDER BY s.is_annual DESC, s.name ASC`
    ).all();
    return Response.json(results || []);
  } catch {
    return Response.json({ error: "Content is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function onRequestPost(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.name || !body.name.trim()) {
    return Response.json({ error: "name required" }, { status: 400 });
  }

  const id = generateId();
  await DB.prepare(
    `INSERT INTO sponsors (id, name, logo, summary, url, is_annual, show_name)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    body.name.trim(),
    body.logo || null,
    body.summary || null,
    body.url || null,
    body.isAnnual || body.is_annual ? 1 : 0,
    showNameValue(body) ?? 0
  ).run();

  const sponsor = await DB.prepare("SELECT * FROM sponsors WHERE id = ?").bind(id).first();
  return Response.json(sponsor, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });
  if (!body.name || !body.name.trim()) {
    return Response.json({ error: "name required" }, { status: 400 });
  }

  await DB.prepare(
    `UPDATE sponsors
     SET name=?, logo=?, summary=?, url=?, is_annual=?, show_name=COALESCE(?, show_name), updated_at=datetime('now')
     WHERE id=?`
  ).bind(
    body.name.trim(),
    body.logo || null,
    body.summary || null,
    body.url || null,
    body.isAnnual || body.is_annual ? 1 : 0,
    showNameValue(body),
    body.id
  ).run();

  const sponsor = await DB.prepare("SELECT * FROM sponsors WHERE id = ?").bind(body.id).first();
  return Response.json(sponsor);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM event_sponsors WHERE sponsor_id = ?").bind(id).run();
  await DB.prepare("DELETE FROM sponsors WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
