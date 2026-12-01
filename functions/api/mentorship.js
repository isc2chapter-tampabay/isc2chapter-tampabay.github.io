// Cloudflare Pages Function: /api/mentorship
// POST is public (Turnstile protected). GET, PUT, DELETE require Cloudflare Access auth.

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
      `SELECT * FROM mentorship_requests
       ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'matched' THEN 1 ELSE 2 END, created_at DESC`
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
  const role = ["mentor", "mentee", "both"].includes(body.role) ? body.role : null;
  const focusAreas = (body.focusAreas || body.focus_areas || "").trim() || null;
  const bio = (body.bio || "").trim() || null;

  if (!name || !isValidEmail(email) || !role) {
    return Response.json({ ok: false, error: "Please enter your name, email, and mentorship role." }, { status: 400 });
  }

  const check = await verifyTurnstile(body.turnstileToken, TURNSTILE_SECRET_KEY, context.request);
  if (!check.success) {
    return Response.json({ ok: false, error: "Bot check failed. Please try again." }, { status: 403 });
  }

  const id = generateId();
  await DB.prepare(
    `INSERT INTO mentorship_requests (id, name, email, linkedin, role, focus_areas, bio)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, name, email, linkedin, role, focusAreas, bio).run();

  return Response.json({
    ok: true,
    message: "You're on the mentorship interest list! We're gathering signups until we have enough mentors and mentees to launch, and we'll reach out once we're ready to start matching.",
  }, { status: 201 });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  const status = ["new", "matched", "archived"].includes(body.status) ? body.status : "new";
  await DB.prepare(
    "UPDATE mentorship_requests SET status=? WHERE id=?"
  ).bind(status, body.id).run();

  const updated = await DB.prepare("SELECT * FROM mentorship_requests WHERE id = ?").bind(body.id).first();
  return Response.json(updated);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM mentorship_requests WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
