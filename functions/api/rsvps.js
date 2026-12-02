// Cloudflare Pages Function: /api/rsvps
// POST is public (Turnstile protected). GET, PUT and DELETE require Cloudflare Access auth.

import { FormError, textField, emailField, readForm, verifyPublicForm, formResponse } from "../_lib/forms.js";
import eventPolicy from "../../src/js/event-policy.js";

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
  return formResponse(async () => {
    const { DB } = context.env;
    const body = await readForm(context.request);
    const eventId = textField(body.eventId ?? body.event_id, 'Event', 100, true);
    const name = textField(body.name, 'Full name', 120, true);
    const email = emailField(body.email);
    const isc2Id = textField(body.isc2Id ?? body.isc2_id, 'ISC2 Member ID', 20) || null;
    if (isc2Id && !/^\d{1,20}$/.test(isc2Id)) throw new FormError('ISC2 Member ID must contain digits only.');
    const notes = textField(body.notes, 'Dietary or accessibility notes', 400) || null;
    const membership = body.isMember ?? body.is_member ?? false;
    if (typeof membership !== 'boolean') throw new FormError('Membership selection must be true or false.');
    await verifyPublicForm(context, body, email);

    const ev = await DB.prepare('SELECT * FROM events WHERE id = ? AND hidden = 0').bind(eventId).first();
    if (!ev) throw new FormError('Event not found.', 404);
    if (eventPolicy.registration(ev).kind !== 'rsvp') {
      throw new FormError('Chapter RSVP is closed or registration is handled by the organizer. Please check the event details.', 409);
    }

    // Duplicate submissions cannot change another person's registration or reveal it.
    await DB.prepare(`INSERT INTO rsvps (id, event_id, name, email, is_member, isc2_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(event_id, email) DO NOTHING`)
      .bind(crypto.randomUUID(), eventId, name, email, membership ? 1 : 0, isc2Id, notes).run();
    return Response.json({ ok: true, message: 'Your RSVP request has been received. If you already registered, your existing details are unchanged. For corrections or cancellation, contact membership@isc2chapter-tampabay.org.' });
  });
}

// Access middleware protects this officer-only attendance endpoint.
export async function onRequestPut(context) {
  return formResponse(async () => {
    const body = await readForm(context.request);
    const id = textField(body.id, 'RSVP', 100, true);
    if (typeof body.attended !== 'boolean') throw new FormError('Attendance must be true or false.');
    const { DB } = context.env;
    const existing = await DB.prepare('SELECT id FROM rsvps WHERE id = ?').bind(id).first();
    if (!existing) throw new FormError('RSVP not found.', 404);
    await DB.prepare("UPDATE rsvps SET attended = ?, attended_at = CASE WHEN ? = 1 THEN COALESCE(attended_at, datetime('now')) ELSE NULL END WHERE id = ?")
      .bind(body.attended ? 1 : 0, body.attended ? 1 : 0, id).run();
    return Response.json(await DB.prepare('SELECT * FROM rsvps WHERE id = ?').bind(id).first());
  });
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const url = new URL(context.request.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM rsvps WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
