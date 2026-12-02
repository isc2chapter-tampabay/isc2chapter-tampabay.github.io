import { PUBLIC_UPDATE_WHERE } from "../_lib/public-content.js";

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
    let results;
    if (includeAll) {
      const res = await DB.prepare(
        "SELECT * FROM updates ORDER BY pinned DESC, date DESC, created_at DESC"
      ).all();
      results = res.results;
    } else {
      const res = await DB.prepare(
        `SELECT * FROM updates
         WHERE ${PUBLIC_UPDATE_WHERE}
         ORDER BY pinned DESC, date DESC, created_at DESC`
      ).all();
      results = res.results;
    }
    return Response.json(results || []);
  } catch {
    return Response.json({ error: "Content is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function onRequestPost(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.title || !body.title.trim()) {
    return Response.json({ error: "title required" }, { status: 400 });
  }

  const id = generateId();
  const level = body.level === "critical" ? "critical" : "general";
  const today = new Date().toISOString().slice(0, 10);

  await DB.prepare(
    `INSERT INTO updates (id, title, body, date, level, link_url, link_text, pinned, expires_at, published)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    body.title.trim(),
    body.body || null,
    body.date || today,
    level,
    body.linkUrl || body.link_url || null,
    body.linkText || body.link_text || null,
    body.pinned ? 1 : 0,
    body.expiresAt || body.expires_at || null,
    body.published === false || body.published === 0 ? 0 : 1
  ).run();

  const update = await DB.prepare("SELECT * FROM updates WHERE id = ?").bind(id).first();
  return Response.json(update, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });
  if (!body.title || !body.title.trim()) {
    return Response.json({ error: "title required" }, { status: 400 });
  }

  const level = body.level === "critical" ? "critical" : "general";

  await DB.prepare(
    `UPDATE updates
     SET title=?, body=?, date=?, level=?, link_url=?, link_text=?, pinned=?, expires_at=?, published=?, updated_at=datetime('now')
     WHERE id=?`
  ).bind(
    body.title.trim(),
    body.body || null,
    body.date,
    level,
    body.linkUrl || body.link_url || null,
    body.linkText || body.link_text || null,
    body.pinned ? 1 : 0,
    body.expiresAt || body.expires_at || null,
    body.published === false || body.published === 0 ? 0 : 1,
    body.id
  ).run();

  const update = await DB.prepare("SELECT * FROM updates WHERE id = ?").bind(body.id).first();
  return Response.json(update);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM updates WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
