// Cloudflare Pages Function: /api/sponsor-inquiries
// POST is public (Turnstile protected). GET, PUT, DELETE require Cloudflare Access auth.

import { FormError, textField, emailField, readForm, verifyPublicForm, formResponse } from "../_lib/forms.js";
import { notifyOfficersOfSponsorInquiry } from "../_lib/discord.js";

const TIERS = ["sustaining", "supporter", "not_sure"];
const STATUSES = ["new", "contacted", "archived"];

export async function onRequestGet(context) {
  const { DB } = context.env;
  try {
    const { results } = await DB.prepare(
      `SELECT * FROM sponsor_inquiries
       ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END, created_at DESC`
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
    const company = textField(body.company, "Company or organization", 160, true);
    const name = textField(body.name, "Contact name", 120, true);
    const email = emailField(body.email);
    const phone = textField(body.phone, "Phone", 40) || null;
    if (phone && !/^[0-9+().\-\s]+(?:\s*(?:x|ext\.?)\s*\d+)?$/i.test(phone)) throw new FormError("Please enter a valid phone number.");
    const tier = TIERS.includes(body.tier) ? body.tier : null;
    if (!tier) throw new FormError("Please choose the sponsorship level you are interested in.");
    const message = textField(body.message, "Message", 2000) || null;
    await verifyPublicForm(context, body, email);
    // A repeat submission never overwrites an open inquiry from the same address
    const result = await DB.prepare(`INSERT INTO sponsor_inquiries (id, company, name, email, phone, tier, message)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
        SELECT 1 FROM sponsor_inquiries WHERE email = ? AND status IN ('new', 'contacted'))`)
      .bind(crypto.randomUUID(), company, name, email, phone, tier, message, email).run();
    // Alert officers only for a new inquiry, without delaying the response
    if (result?.meta?.changes) {
      // Logs only the outcome, never the inquiry's contents
      const alert = notifyOfficersOfSponsorInquiry(context.env, { company, tier }, new URL(context.request.url).origin)
        .then((status) => console.log(`Officer sponsor alert: ${status}`));
      if (typeof context.waitUntil === "function") context.waitUntil(alert);
      else await alert;
    }
    return Response.json({ ok: true, message: "Thank you for your interest in sponsoring the chapter. A chapter officer will contact you soon. If you already sent an inquiry, it is unchanged." });
  });
}

export async function onRequestPut(context) {
  const { DB } = context.env;
  const body = await context.request.json();
  if (!body.id) return Response.json({ error: "id required" }, { status: 400 });

  const status = STATUSES.includes(body.status) ? body.status : "new";
  await DB.prepare(
    "UPDATE sponsor_inquiries SET status=?, archived_at=CASE WHEN ? = 'archived' THEN COALESCE(archived_at, datetime('now')) ELSE NULL END WHERE id=?"
  ).bind(status, status, body.id).run();

  const updated = await DB.prepare("SELECT * FROM sponsor_inquiries WHERE id = ?").bind(body.id).first();
  return Response.json(updated);
}

export async function onRequestDelete(context) {
  const { DB } = context.env;
  const id = new URL(context.request.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  await DB.prepare("DELETE FROM sponsor_inquiries WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}
