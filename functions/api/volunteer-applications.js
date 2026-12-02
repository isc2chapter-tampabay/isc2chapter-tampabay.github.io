// Cloudflare Pages Function: /api/volunteer-applications
// POST is public (Turnstile protected). GET/PUT/DELETE require Cloudflare Access auth.

import { FormError, textField, emailField, profileField, readForm, verifyPublicForm, formResponse } from "../_lib/forms.js";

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
  return formResponse(async () => {
    const { DB } = context.env;
    const body = await readForm(context.request);
    const name = textField(body.name, 'Full name', 120, true);
    const email = emailField(body.email);
    const linkedin = profileField(body.linkedin);
    const availability = textField(body.availability, 'Availability', 500) || null;
    const notes = textField(body.notes, 'Experience or note', 2000) || null;
    const roleId = textField(body.roleId ?? body.role_id, 'Role', 100) || null;
    let roleName = 'General Volunteer / Wherever Needed';
    await verifyPublicForm(context, body, email);
    if (roleId) {
      const role = await DB.prepare("SELECT id, name FROM volunteer_roles WHERE id = ? AND status = 'open'").bind(roleId).first();
      if (!role) throw new FormError('That opening is no longer accepting applications. Please choose another role or General Volunteer.', 409);
      roleName = role.name;
    }
    await DB.prepare(`INSERT INTO volunteer_applications (id, role_id, role_name, name, email, linkedin, availability, notes)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
        SELECT 1 FROM volunteer_applications WHERE email = ? AND role_id IS ? AND status <> 'archived')`)
      .bind(crypto.randomUUID(), roleId, roleName, name, email, linkedin, availability, notes, email, roleId).run();
    return Response.json({ ok: true, message: 'Your volunteer interest has been received. Existing applications are unchanged. A chapter officer will follow up. Contact the chapter to update your details.' });
  });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  const status = ["new", "contacted", "accepted", "archived"].includes(body.status)
    ? body.status
    : "new";

  await DB.prepare(
    "UPDATE volunteer_applications SET status=?, archived_at=CASE WHEN ? = 'archived' THEN COALESCE(archived_at, datetime('now')) ELSE NULL END WHERE id=?"
  ).bind(status, status, body.id).run();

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
