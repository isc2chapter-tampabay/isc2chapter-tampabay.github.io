import test from 'node:test';
import assert from 'node:assert/strict';
import { createDB, seedEvent } from './helpers/db.mjs';
import * as rsvps from '../functions/api/rsvps.js';
import * as mentorship from '../functions/api/mentorship.js';
import * as volunteers from '../functions/api/volunteer-applications.js';
import * as subscribe from '../functions/api/subscribe.js';
import * as sponsorInquiries from '../functions/api/sponsor-inquiries.js';

const input = { eventId: 'event-1', name: 'Original guest', email: 'guest@example.invalid', isc2Id: '12345', notes: 'Accessible entrance', turnstileToken: 'test-token' };
function context(DB, body = input, env = {}) {
  return { request: new Request('https://isc2chapter-tampabay.org/api/rsvps', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' }, body: JSON.stringify(body) }), env: { DB, TURNSTILE_SECRET_KEY: 'test-secret', ...env } };
}
function bot(t, result = { success: true, hostname: 'isc2chapter-tampabay.org' }) {
  t.mock.method(globalThis, 'fetch', async () => Response.json(result));
}
for (const [name, handler, body, table] of [
  ['RSVP', rsvps, input, 'rsvps'],
  ['mentorship', mentorship, { ...input, role: 'mentee' }, 'mentorship_requests'],
  ['volunteer', volunteers, input, 'volunteer_applications'],
  ['sponsor inquiry', sponsorInquiries, { ...input, company: 'Acme', tier: 'supporter' }, 'sponsor_inquiries'],
  ['newsletter', subscribe, input, 'rsvps']
]) {
  test(`${name} fails closed when bot service is unconfigured`, async t => {
    const DB = createDB(); t.after(() => DB.close()); seedEvent(DB);
    const res = await handler.onRequestPost(context(DB, body, { TURNSTILE_SECRET_KEY: undefined }));
    assert.equal(res.status, 503);
    assert.equal(DB.sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
  });
}
test('duplicate RSVP preserves original details and returns indistinguishable success', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close()); seedEvent(DB);
  const first = await rsvps.onRequestPost(context(DB));
  const second = await rsvps.onRequestPost(context(DB, { ...input, name: 'Impersonator', isc2Id: '999', notes: 'Replaced' }));
  assert.equal(first.status, second.status);
  assert.deepEqual(await first.json(), await second.json());
  const row = DB.sqlite.prepare('SELECT * FROM rsvps').get();
  assert.equal(row.name, 'Original guest'); assert.equal(row.isc2_id, '12345'); assert.equal(row.notes, 'Accessible entrance');
});
for (const [name, overrides] of [
  ['disabled', { rsvp_enabled: 0 }], ['past', { date: '2000-01-01' }],
  ['conference', { type: 'community', title: 'BSides Tampa 2099', url: 'https://bsidestampa.net' }],
  ['external registration', { register_url: 'https://example.org/tickets' }]
]) {
  test(`RSVP rejects ${name} events at the API`, async t => {
    bot(t); const DB = createDB(); t.after(() => DB.close()); seedEvent(DB, overrides);
    const res = await rsvps.onRequestPost(context(DB)); assert.equal(res.status, 409);
    assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM rsvps').get().n, 0);
  });
}
test('malformed scalar fields receive 400 instead of throwing', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close());
  const res = await rsvps.onRequestPost(context(DB, { ...input, name: { bad: true } }));
  assert.equal(res.status, 400);
});
test('bot tokens issued for other hostnames cannot submit', async t => {
  bot(t, { success: true, hostname: 'attacker.example' });
  const DB = createDB(); t.after(() => DB.close()); seedEvent(DB);
  assert.equal((await rsvps.onRequestPost(context(DB))).status, 403);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM rsvps').get().n, 0);
});
test('a closed volunteer role rejects applications', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close());
  DB.sqlite.exec("INSERT INTO volunteer_roles(id,name,status) VALUES ('closed','Closed role','filled')");
  const res = await volunteers.onRequestPost(context(DB, { ...input, roleId: 'closed' }));
  assert.equal(res.status, 409);
});
test('application text and request bodies are bounded', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close());
  assert.equal((await mentorship.onRequestPost(context(DB, { ...input, role: 'mentee', bio: 'x'.repeat(2001) }))).status, 400);
  assert.equal((await mentorship.onRequestPost(context(DB, { ...input, role: 'mentee', bio: 'x'.repeat(20000) }))).status, 413);
});
test('repeated valid bot checks are still rate limited', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close()); seedEvent(DB);
  for (let i = 0; i < 10; i++) assert.ok((await rsvps.onRequestPost(context(DB))).ok);
  assert.equal((await rsvps.onRequestPost(context(DB))).status, 429);
});
test('invalid bot tokens cannot consume another email address allowance', async t => {
  let valid = false;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: valid, hostname: 'isc2chapter-tampabay.org' }));
  const DB = createDB(); t.after(() => DB.close()); seedEvent(DB);
  for (let i = 0; i < 10; i++) assert.equal((await rsvps.onRequestPost(context(DB))).status, 403);
  valid = true;
  const victim = context(DB);
  victim.request.headers.set('CF-Connecting-IP', '192.0.2.2');
  assert.equal((await rsvps.onRequestPost(victim)).status, 200);
});
test('newsletter signup cannot retag an existing subscriber without ownership verification', async t => {
  const DB = createDB(); t.after(() => DB.close());
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(String(url));
    if (String(url).includes('/siteverify')) return Response.json({ success: true, hostname: 'isc2chapter-tampabay.org' });
    if (String(url).endsWith('/members')) return Response.json({ title: 'Member Exists' }, { status: 400 });
    throw new Error('Unexpected downstream mutation');
  });
  const response = await subscribe.onRequestPost(context(DB, { ...input, source: 'study-groups' }, { MAILCHIMP_API_KEY: 'mock', MAILCHIMP_LIST_ID: 'list', MAILCHIMP_SERVER_PREFIX: 'us1' }));
  assert.equal(response.status, 200);
  assert.equal(calls.some(url => url.includes('/tags')), false);
});
test('new newsletter interests are attached to the provider-returned pending member', async t => {
  const DB = createDB(); t.after(() => DB.close());
  const mutations = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).includes('/siteverify')) return Response.json({ success: true, hostname: 'isc2chapter-tampabay.org' });
    mutations.push({ url: String(url), body: JSON.parse(options.body) });
    if (String(url).endsWith('/members')) return Response.json({ id: 'provider-member-id', status: 'pending' });
    return new Response(null, { status: 204 });
  });
  const response = await subscribe.onRequestPost(context(DB, { ...input, source: 'study-groups' }, { MAILCHIMP_API_KEY: 'mock', MAILCHIMP_LIST_ID: 'list', MAILCHIMP_SERVER_PREFIX: 'us1' }));
  assert.equal(response.status, 200);
  assert.equal(mutations[0].body.status, 'pending');
  assert.equal(mutations[1].url, 'https://us1.api.mailchimp.com/3.0/lists/list/members/provider-member-id/tags');
  assert.deepEqual(mutations[1].body.tags, [{ name: 'isc2-study-group', status: 'active' }]);
});
test('only officer endpoint can set attendance and clear it again', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close()); seedEvent(DB);
  await rsvps.onRequestPost(context(DB, { ...input, attended: true }));
  const row = DB.sqlite.prepare('SELECT * FROM rsvps').get(); assert.equal(row.attended, 0);
  assert.equal(typeof rsvps.onRequestPut, 'function');
  const mark = await rsvps.onRequestPut({ ...context(DB, { id: row.id, attended: true }), data: { user: { email: 'officer@example.invalid' } } });
  const marked = await mark.json(); assert.equal(marked.attended, 1); assert.ok(marked.attended_at);
  const clear = await rsvps.onRequestPut(context(DB, { id: row.id, attended: false }));
  assert.equal((await clear.json()).attended_at, null);
});

for (const [handler, table] of [[mentorship, 'mentorship_requests'], [volunteers, 'volunteer_applications']]) {
  test(`${table} archive date starts on archive, persists on repeat, clears on reopen`, async t => {
    bot(t); const DB = createDB(); t.after(() => DB.close());
    await handler.onRequestPost(context(DB, { ...input, role: 'mentee' }));
    const { id } = DB.sqlite.prepare(`SELECT id FROM ${table}`).get();
    await handler.onRequestPut(context(DB, { id, status: 'archived' }));
    const first = DB.sqlite.prepare(`SELECT archived_at FROM ${table}`).get().archived_at;
    assert.ok(first);
    await handler.onRequestPut(context(DB, { id, status: 'archived' }));
    assert.equal(DB.sqlite.prepare(`SELECT archived_at FROM ${table}`).get().archived_at, first);
    await handler.onRequestPut(context(DB, { id, status: 'new' }));
    assert.equal(DB.sqlite.prepare(`SELECT archived_at FROM ${table}`).get().archived_at, null);
  });
}

const sponsorInput = { company: 'Acme Security', name: 'Pat Sponsor', email: 'pat@example.invalid', phone: '(813) 555-0100', tier: 'sustaining', message: 'Interested in Q1', turnstileToken: 'test-token' };

test('sponsor inquiry is stored with its details', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close());
  const res = await sponsorInquiries.onRequestPost(context(DB, sponsorInput));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  const row = DB.sqlite.prepare('SELECT company,name,email,phone,tier,message,status FROM sponsor_inquiries').get();
  assert.deepEqual({ ...row }, { company: 'Acme Security', name: 'Pat Sponsor', email: 'pat@example.invalid', phone: '(813) 555-0100', tier: 'sustaining', message: 'Interested in Q1', status: 'new' });
});

for (const [label, overrides] of [
  ['missing company', { company: '' }], ['unknown tier', { tier: 'platinum' }],
  ['bad phone', { phone: 'call me maybe' }], ['long message', { message: 'x'.repeat(2001) }]
]) {
  test(`sponsor inquiry rejects ${label} without storing it`, async t => {
    bot(t); const DB = createDB(); t.after(() => DB.close());
    const res = await sponsorInquiries.onRequestPost(context(DB, { ...sponsorInput, ...overrides }));
    assert.equal(res.status, 400);
    assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM sponsor_inquiries').get().n, 0);
  });
}

test('repeat sponsor inquiry keeps the open one and returns the same response', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close());
  const first = await sponsorInquiries.onRequestPost(context(DB, sponsorInput));
  const second = await sponsorInquiries.onRequestPost(context(DB, { ...sponsorInput, company: 'Impersonator', message: 'Replaced' }));
  assert.deepEqual(await first.json(), await second.json());
  const rows = DB.sqlite.prepare('SELECT company,message FROM sponsor_inquiries').all();
  assert.deepEqual(rows.map(r => ({ ...r })), [{ company: 'Acme Security', message: 'Interested in Q1' }]);
});

test('sponsor inquiry archive date starts on archive, persists on repeat, clears on reopen', async t => {
  bot(t); const DB = createDB(); t.after(() => DB.close());
  await sponsorInquiries.onRequestPost(context(DB, sponsorInput));
  const { id } = DB.sqlite.prepare('SELECT id FROM sponsor_inquiries').get();
  await sponsorInquiries.onRequestPut(context(DB, { id, status: 'archived' }));
  const first = DB.sqlite.prepare('SELECT archived_at FROM sponsor_inquiries').get().archived_at;
  assert.ok(first);
  await sponsorInquiries.onRequestPut(context(DB, { id, status: 'archived' }));
  assert.equal(DB.sqlite.prepare('SELECT archived_at FROM sponsor_inquiries').get().archived_at, first);
  await sponsorInquiries.onRequestPut(context(DB, { id, status: 'contacted' }));
  assert.equal(DB.sqlite.prepare('SELECT archived_at FROM sponsor_inquiries').get().archived_at, null);
});

const officerHook = 'https://discord.com/api/webhooks/123/officer-token';
function botAndDiscord(t, discord = async () => new Response(null, { status: 204 })) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).startsWith('https://discord.com/')) { calls.push(JSON.parse(init.body)); return discord(); }
    return Response.json({ success: true, hostname: 'isc2chapter-tampabay.org' });
  });
  return calls;
}

test('new sponsor inquiry alerts officers with only the organization and tier', async t => {
  const calls = botAndDiscord(t); const DB = createDB(); t.after(() => DB.close());
  const res = await sponsorInquiries.onRequestPost(context(DB, sponsorInput, { OFFICER_DISCORD_WEBHOOK_URL: officerHook }));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.match(calls[0].content, /Acme Security/);
  assert.match(calls[0].content, /Sustaining Partner/);
  assert.match(calls[0].content, /\/admin\//);
  assert.doesNotMatch(JSON.stringify(calls[0]), /pat@example|555-0100|Pat Sponsor|Interested in Q1/);
  assert.deepEqual(calls[0].allowed_mentions, { parse: [] });
});

test('repeat sponsor inquiry does not alert officers again', async t => {
  const calls = botAndDiscord(t); const DB = createDB(); t.after(() => DB.close());
  const env = { OFFICER_DISCORD_WEBHOOK_URL: officerHook };
  await sponsorInquiries.onRequestPost(context(DB, sponsorInput, env));
  await sponsorInquiries.onRequestPost(context(DB, { ...sponsorInput, company: 'Again' }, env));
  assert.equal(calls.length, 1);
});

test('sponsor inquiry skips the alert when no officer webhook is set', async t => {
  const calls = botAndDiscord(t); const DB = createDB(); t.after(() => DB.close());
  const res = await sponsorInquiries.onRequestPost(context(DB, sponsorInput, { DISCORD_WEBHOOK_URL: officerHook }));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('a failing officer alert does not fail the sponsor inquiry', async t => {
  botAndDiscord(t, async () => { throw new Error('network down'); }); const DB = createDB(); t.after(() => DB.close());
  const res = await sponsorInquiries.onRequestPost(context(DB, sponsorInput, { OFFICER_DISCORD_WEBHOOK_URL: officerHook }));
  assert.equal(res.status, 200);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM sponsor_inquiries').get().n, 1);
});
