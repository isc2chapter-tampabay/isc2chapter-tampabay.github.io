// Cloudflare Pages Function: /api/mentorship
// POST is public (Turnstile protected). GET, PUT, DELETE require Cloudflare Access auth.

import { FormError, textField, emailField, profileField, readForm, verifyPublicForm, formResponse } from "../_lib/forms.js";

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
  return formResponse(async () => {
    const { DB } = context.env;
    const body = await readForm(context.request);
    const name = textField(body.name, 'Full name', 120, true);
    const email = emailField(body.email);
    const linkedin = profileField(body.linkedin);
    const role = ['mentor', 'mentee', 'both'].includes(body.role) ? body.role : null;
    if (!role) throw new FormError('Please select a mentorship role.');
    const focusAreas = textField(body.focusAreas ?? body.focus_areas, 'Focus areas', 500) || null;
    const bio = textField(body.bio, 'Background and goals', 2000) || null;
    await verifyPublicForm(context, body, email);
    await DB.prepare(`INSERT INTO mentorship_requests (id, name, email, linkedin, role, focus_areas, bio)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
        SELECT 1 FROM mentorship_requests WHERE email = ? AND status IN ('new', 'matched'))`)
      .bind(crypto.randomUUID(), name, email, linkedin, role, focusAreas, bio, email).run();
    return Response.json({ ok: true, message: "Your mentorship interest has been received. Existing requests are unchanged. The program is not yet active; we'll contact you when matching is ready. Contact the chapter to update your details." });
  });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  const status = ["new", "matched", "archived"].includes(body.status) ? body.status : "new";
  await DB.prepare(
    "UPDATE mentorship_requests SET status=?, archived_at=CASE WHEN ? = 'archived' THEN COALESCE(archived_at, datetime('now')) ELSE NULL END WHERE id=?"
  ).bind(status, status, body.id).run();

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
