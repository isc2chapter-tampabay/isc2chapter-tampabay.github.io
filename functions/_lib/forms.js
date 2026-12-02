const MAX_BODY = 16 * 1024;

export class FormError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function textField(value, label, max, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') throw new FormError(`${label} must be text.`);
  const text = value.trim();
  if ((required && !text) || text.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
    throw new FormError(`${label} ${required && !text ? 'is required' : `must be at most ${max} characters`}.`);
  }
  return text;
}

export function emailField(value) {
  const email = textField(value, 'Email', 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FormError('Please enter a valid email address.');
  return email;
}

export function profileField(value) {
  const url = textField(value, 'LinkedIn URL', 500);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !/^(www\.)?linkedin\.com$/.test(parsed.hostname) || parsed.username || parsed.password) throw new Error();
    return parsed.href;
  } catch { throw new FormError('Please use an https://linkedin.com profile URL.'); }
}

export async function readForm(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new FormError('Use a JSON request.', 415);
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) throw new FormError('Request is too large.', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new FormError('Invalid request.');
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel(); throw new FormError('Request is too large.', 413); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new FormError('Invalid request.'); }
}

export async function verifyPublicForm(context, body, email) {
  const { request, env } = context;
  if (!env.TURNSTILE_SECRET_KEY) throw new FormError('This form is temporarily unavailable. Please contact the chapter.', 503);
  const token = textField(body.turnstileToken, 'Bot check', 2048);
  if (!token) throw new FormError('Please complete the bot check.', 403);

  // Store keyed hashes, never raw IP addresses or email addresses, for ten minutes.
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.TURNSTILE_SECRET_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const window = Math.floor(now / 600);
  await env.DB.prepare('DELETE FROM form_rate_limits WHERE expires_at <= ?').bind(now).run();
  async function rateLimit(subject, limit) {
    const hash = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${window}:${subject}`));
    const id = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    const row = await env.DB.prepare(`INSERT INTO form_rate_limits (id, count, expires_at) VALUES (?, 1, ?)
      ON CONFLICT(id) DO UPDATE SET count = count + 1 RETURNING count`).bind(id, (window + 1) * 600).first();
    if (row.count > limit) throw new FormError('Too many attempts. Please try again in ten minutes.', 429);
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) await rateLimit(`ip:${ip}`, 60);
  let result;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error();
    result = await response.json();
  } catch { throw new FormError('Bot verification is temporarily unavailable. Please try again.', 503); }
  const hostname = new URL(request.url).hostname.replace(/^www\./, '');
  if (!result.success || typeof result.hostname !== 'string' || result.hostname.replace(/^www\./, '') !== hostname) {
    throw new FormError('Bot check failed. Please refresh it and try again.', 403);
  }
  // Invalid tokens cannot lock another person's email out of every form.
  await rateLimit(`email:${email}`, 10);
}

export async function formResponse(work) {
  try { return await work(); }
  catch (error) {
    if (!(error instanceof FormError)) console.error('Form request failed', error.name);
    const status = error instanceof FormError ? error.status : 503;
    return Response.json({ ok: false, error: error instanceof FormError ? error.message : 'This form is temporarily unavailable. Please try again later.' }, {
      status, headers: { 'Cache-Control': 'no-store', ...(status === 429 ? { 'Retry-After': '600' } : {}) }
    });
  }
}
