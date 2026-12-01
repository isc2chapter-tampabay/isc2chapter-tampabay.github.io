// Cloudflare Pages Function: /api/rsvps
// POST is public (Turnstile protected). GET and DELETE require Cloudflare Access auth.

function generateId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

async function verifyTurnstile(token, secret, request) {
  if (!secret) return { success: true }; // Local dev fallback when secret isn't set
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
  const url = new URL(context.request.url);
  const eventId = url.searchParams.get("event_id");

  try {
    if (eventId) {
      const { results } = await DB.prepare(
        "SELECT * FROM rsvps WHERE event_id = ? ORDER BY created_at DESC"
      ).bind(eventId).all();
      return Response.json(results || []);
    }
    const { results } = await DB.prepare(
      `SELECT r.*, e.title AS event_title, e.date AS event_date
       FROM rsvps r
       LEFT JOIN events e ON e.id = r.event_id
       ORDER BY r.created_at DESC`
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

  const eventId = (body.eventId || body.event_id || "").trim();
  const name = (body.name || "").trim();
  const email = (body.email || "").trim().toLowerCase();
  const isMember = body.isMember || body.is_member ? 1 : 0;
  const isc2Id = (body.isc2Id || body.isc2_id || "").trim() || null;
  const notes = (body.notes || "").trim().slice(0, 400) || null;

  if (!eventId) {
    return Response.json({ ok: false, error: "Event is required." }, { status: 400 });
  }
  if (!name) {
    return Response.json({ ok: false, error: "Please enter your full name." }, { status: 400 });
  }
  if (!isValidEmail(email)) {
    return Response.json({ ok: false, error: "Please enter a valid email address." }, { status: 400 });
  }

  const check = await verifyTurnstile(body.turnstileToken, TURNSTILE_SECRET_KEY, context.request);
  if (!check.success) {
    return Response.json({ ok: false, error: "Bot check failed. Please try again." }, { status: 403 });
  }

  // Ensure event exists and is public
  const ev = await DB.prepare("SELECT id, title FROM events WHERE id = ? AND hidden = 0").bind(eventId).first();
  if (!ev) {
    return Response.json({ ok: false, error: "Event not found." }, { status: 404 });
  }

  // Upsert by (event_id, email) so attendees can update their details cleanly
  const existing = await DB.prepare(
    "SELECT id FROM rsvps WHERE event_id = ? AND email = ?"
  ).bind(eventId, email).first();

  if (existing) {
    await DB.prepare(
      "UPDATE rsvps SET name=?, is_member=?, isc2_id=?, notes=? WHERE id=?"
    ).bind(name, isMember, isc2Id, notes, existing.id).run();
    return Response.json({
      ok: true,
      updated: true,
      message: `Your RSVP for ${ev.title} has been updated. See you there!`,
    });
  }

  const id = generateId();
  await DB.prepare(
    `INSERT INTO rsvps (id, event_id, name, email, is_member, isc2_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, eventId, name, email, isMember, isc2Id, notes).run();

  return Response.json({
    ok: true,
    message: `You're on the list for ${ev.title}! We look forward to seeing you there.`,
  }, { status: 201 });
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM rsvps WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
