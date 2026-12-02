import { FormError, textField, emailField, readForm, verifyPublicForm, formResponse } from "../_lib/forms.js";

// Cloudflare Pages Function: POST /api/subscribe
// Validates email, verifies Turnstile, adds subscriber to Mailchimp with
// status="pending" (triggers Mailchimp's double opt-in confirmation email),
// then tags new pending subscriptions based on the form's "source".
// Existing audience members are never retagged by public requests.
//
// Required Cloudflare Pages environment variables:
//   MAILCHIMP_API_KEY        (secret)
//   MAILCHIMP_LIST_ID        (audience ID)
//   MAILCHIMP_SERVER_PREFIX  (e.g. "us21", the subdomain in Mailchimp API URLs)
//   TURNSTILE_SECRET_KEY     (secret)

// Allowlist of form sources → { tags applied, confirmation message shown }.
// Each new signup form on the site just needs a `data-source` that matches a
// key here. Unknown sources fall back to the default "website" entry.
const SOURCES = {
  "website": {
    tags: ["website-signup"],
    message: "Check your inbox for a confirmation link.",
  },
  "study-groups": {
    tags: ["isc2-study-group"],
    message: "Check your inbox for the confirmation link. We'll ping you when a group forms.",
  },
};

export async function onRequestPost(context) {
  return formResponse(async () => {
    const body = await readForm(context.request);
    const email = emailField(body.email);
    const sourceKey = textField(body.source, 'Signup source', 40) || 'website';
    const source = Object.hasOwn(SOURCES, sourceKey) ? SOURCES[sourceKey] : SOURCES.website;
    await verifyPublicForm(context, body, email);
    const mc = await addToMailchimp(email, source.tags, context.env);
    if (!mc.ok) throw new FormError('Email signup is temporarily unavailable. Please try again later.', 503);
    return json({ ok: true, message: 'If confirmation is needed, check your inbox for a link. Existing subscriptions and interests remain unchanged; contact the chapter to update them.' });
  });
}

async function addToMailchimp(email, tagNames, env) {
  const { MAILCHIMP_API_KEY, MAILCHIMP_LIST_ID, MAILCHIMP_SERVER_PREFIX } = env;
  if (!MAILCHIMP_API_KEY || !MAILCHIMP_LIST_ID || !MAILCHIMP_SERVER_PREFIX) {
    return { ok: false, error: "Subscription service is not configured." };
  }

  const basicAuth = `Basic ${btoa(`anystring:${MAILCHIMP_API_KEY}`)}`;
  const listUrl = `https://${MAILCHIMP_SERVER_PREFIX}.api.mailchimp.com/3.0/lists/${MAILCHIMP_LIST_ID}`;

  // Step 1: add as pending (triggers double opt-in for new members, errors with
  // "Member Exists" for existing members, which we treat as success).
  const addRes = await fetch(`${listUrl}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: basicAuth },
    body: JSON.stringify({ email_address: email, status: "pending" }),
  });

  if (!addRes.ok) {
    const err = await addRes.json().catch(() => ({}));
    const alreadyMember = err.title === "Member Exists" || /already a list member/i.test(err.detail || "");
    if (!alreadyMember) {
      return { ok: false };
    }
    // A public form cannot prove ownership of an existing subscriber's address.
    return { ok: true };
  }
  const member = await addRes.json();

  // Apply interests only to a newly created pending subscription.
  // Tag failure is non-fatal; the confirmation request already succeeded.
  if (tagNames && tagNames.length > 0 && typeof member.id === "string") {
    const hash = encodeURIComponent(member.id);
    const tagRes = await fetch(`${listUrl}/members/${hash}/tags`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: basicAuth },
      body: JSON.stringify({
        tags: tagNames.map((name) => ({ name, status: "active" })),
      }),
    });
    if (!tagRes.ok) {
      console.error("Mailchimp tagging failed:", tagRes.status);
    }
  }

  return { ok: true };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
