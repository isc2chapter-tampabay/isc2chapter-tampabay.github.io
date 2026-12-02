// Cloudflare Pages Function: /api/volunteer-roles
// GET is public (returns open roles, or all roles when ?all=1). POST/PUT/DELETE require Cloudflare Access auth.

function generateId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestGet(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const includeAll = url.searchParams.get("all") === "1";

  try {
    const sql = includeAll
      ? `SELECT r.*,
           (SELECT COUNT(*) FROM volunteer_applications a WHERE a.role_id = r.id) AS application_count
         FROM volunteer_roles r
         ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, r.sort_order ASC, r.name ASC`
      : `SELECT * FROM volunteer_roles
         WHERE status = 'open'
         ORDER BY sort_order ASC, name ASC`;
    const { results } = await DB.prepare(sql).all();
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
  const category = ["general", "board", "event", "committee"].includes(body.category)
    ? body.category
    : "general";
  const status = ["open", "filled", "paused"].includes(body.status) ? body.status : "open";
  const sortOrder = Number.isFinite(Number(body.sortOrder ?? body.sort_order))
    ? Number(body.sortOrder ?? body.sort_order)
    : 0;

  await DB.prepare(
    `INSERT INTO volunteer_roles (id, name, category, description, commitment, status, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    body.name.trim(),
    category,
    body.description || null,
    body.commitment || null,
    status,
    sortOrder
  ).run();

  const role = await DB.prepare("SELECT * FROM volunteer_roles WHERE id = ?").bind(id).first();
  return Response.json(role, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });
  if (!body.name || !body.name.trim()) {
    return Response.json({ error: "name required" }, { status: 400 });
  }

  const category = ["general", "board", "event", "committee"].includes(body.category)
    ? body.category
    : "general";
  const status = ["open", "filled", "paused"].includes(body.status) ? body.status : "open";
  const sortOrder = Number.isFinite(Number(body.sortOrder ?? body.sort_order))
    ? Number(body.sortOrder ?? body.sort_order)
    : 0;

  await DB.prepare(
    `UPDATE volunteer_roles
     SET name=?, category=?, description=?, commitment=?, status=?, sort_order=?, updated_at=datetime('now')
     WHERE id=?`
  ).bind(
    body.name.trim(),
    category,
    body.description || null,
    body.commitment || null,
    status,
    sortOrder,
    body.id
  ).run();

  const role = await DB.prepare("SELECT * FROM volunteer_roles WHERE id = ?").bind(body.id).first();
  return Response.json(role);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("UPDATE volunteer_applications SET role_id = NULL WHERE role_id = ?").bind(id).run();
  await DB.prepare("DELETE FROM volunteer_roles WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
