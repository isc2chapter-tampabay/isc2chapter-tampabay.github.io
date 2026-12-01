// Cloudflare Pages Function: /api/volunteer-applications
// POST is public (Turnstile protected). GET/PUT/DELETE require Cloudflare Access auth.

function generateId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

async function verifyTurnstile(token, secret, request) {
  if (!secret) return { success: true };
  if (!token) return { success: false };
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.append("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });
  return res.json();
}

export async function onRequestGet(context) {
  const { DB } = context.env;
  try {
    const { results } = await DB.prepare(
      `SELECT a.*, r.status AS role_status
       FROM volunteer_applications a
       LEFT JOIN volunteer_roles r ON r.id = a.role_id
       ORDER BY CASE a.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 WHEN 'accepted' THEN 2 ELSE 3 END, a.created_at DESC`
    ).all();
    return Response.json(results || []);
  } catch {
    return Response.json([]);
  }
}

export async function onRequestPost(context) {
  const { DB, TURNSTILE_SECRET_KEY } = context.env;

  let body;
  try {
    body = await context.request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const name = (body.name || "").trim();
  const email = (body.email || "").trim().toLowerCase();
  const linkedin = (body.linkedin || "").trim() || null;
  const availability = (body.availability || "").trim() || null;
  const notes = (body.notes || "").trim() || null;
  let roleId = (body.roleId || body.role_id || "").trim() || null;
  let roleName = (body.roleName || body.role_name || "").trim();

  if (!name || !isValidEmail(email)) {
    return Response.json({ ok: false, error: "Please enter your name and a valid email address." }, { status: 400 });
  }

  const check = await verifyTurnstile(body.turnstileToken, TURNSTILE_SECRET_KEY, context.request);
  if (!check.success) {
    return Response.json({ ok: false, error: "Bot check failed. Please try again." }, { status: 403 });
  }

  // Resolve role name from D1 if roleId was provided
  if (roleId) {
    const role = await DB.prepare("SELECT id, name FROM volunteer_roles WHERE id = ?").bind(roleId).first();
    if (role) {
      roleName = role.name;
    } else {
      roleId = null;
    }
  }
  if (!roleName) {
    roleName = "General Volunteer / Wherever Needed";
  }

  const id = generateId();
  await DB.prepare(
    `INSERT INTO volunteer_applications (id, role_id, role_name, name, email, linkedin, availability, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, roleId, roleName, name, email, linkedin, availability, notes).run();

  return Response.json({
    ok: true,
    message: `Thanks for applying for "${roleName}"! A chapter board member will follow up with you soon.`,
  }, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  const status = ["new", "contacted", "accepted", "archived"].includes(body.status)
    ? body.status
    : "new";

  await DB.prepare(
    "UPDATE volunteer_applications SET status=? WHERE id=?"
  ).bind(status, body.id).run();

  const updated = await DB.prepare("SELECT * FROM volunteer_applications WHERE id = ?").bind(body.id).first();
  return Response.json(updated);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM volunteer_applications WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
