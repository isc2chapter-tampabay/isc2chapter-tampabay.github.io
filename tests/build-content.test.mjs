import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as nativeSetTimeout } from 'node:timers';

const require = createRequire(import.meta.url);
const loaders = [
  ['events', 'events'], ['presentations', 'presentations'], ['sponsors', 'sponsors'],
  ['updates', 'updates'], ['volunteerRoles', 'volunteer-roles']
];

function useApi(t, fetchImpl, url = 'https://chapter.example') {
  const previous = process.env.API_URL;
  if (url === null) delete process.env.API_URL;
  else process.env.API_URL = url;
  t.after(() => {
    if (previous === undefined) delete process.env.API_URL;
    else process.env.API_URL = previous;
  });
  t.mock.method(globalThis, 'fetch', fetchImpl);
}

for (const [name, endpoint] of loaders) {
  const load = require(`../src/_data/${name}.js`);
  test(`${name}: configured API failure stops build without fallback content`, async (t) => {
    useApi(t, async () => new Response('Unavailable', { status: 503 }));
    await assert.rejects(load(), /503/);
  });
  test(`${name}: network failures stop build`, async (t) => {
    useApi(t, async () => { throw new Error('Network unavailable'); });
    await assert.rejects(load(), /Network unavailable/);
  });
  test(`${name}: non-array API results stop build`, async (t) => {
    useApi(t, async () => new Response('{"error":"unexpected"}'));
    await assert.rejects(load(), /array/i);
  });
  test(`${name}: malformed JSON stops build`, async (t) => {
    useApi(t, async () => new Response('{invalid json'));
    await assert.rejects(load(), /JSON|Unexpected|property/i);
  });
  test(`${name}: successful empty API result stays empty`, async (t) => {
    let requested;
    useApi(t, async (url) => { requested = url; return Response.json([]); });
    assert.deepEqual(await load(), []);
    assert.equal(requested, `https://chapter.example/api/${endpoint}`);
  });
  test(`${name}: absent API URL uses local fixtures without network`, async (t) => {
    useApi(t, async () => { assert.fail('Offline build attempted a network request'); }, null);
    const expected = JSON.parse(fs.readFileSync(new URL(`../src/_fallbacks/${name}.json`, import.meta.url), 'utf8'));
    const data = await load();
    assert.equal(data.length, expected.length);
    if (name !== 'events') assert.deepEqual(data, expected);
    else assert.deepEqual(data.map(({ title }) => title), expected.map(({ title }) => title));
  });
}

test('event loader preserves API field mapping and enriched arrays', async (t) => {
  useApi(t, async () => Response.json([{ id: 'event-1', title: 'Meeting', date: '2026-12-01', start_time: '10:00 AM', end_time: '2:00 PM', cpe_credits: '4 CPEs', rsvp_enabled: 0, is_external: 1, host_org: 'Host', register_url: 'https://registration.example', presentations: [{ id: 7 }], sponsors: [{ id: 8 }] }]));
  const [event] = await require('../src/_data/events.js')();
  assert.equal(event.startTime, '10:00 AM');
  assert.equal(event.cpeCredits, '4 CPEs');
  assert.equal(event.rsvpEnabled, false);
  assert.equal(event.isExternal, true);
  assert.deepEqual(event.presentations, [{ id: 7 }]);
  assert.deepEqual(event.sponsors, [{ id: 8 }]);
});

test('API build requests have a bounded timeout that aborts stalled responses', async (t) => {
  let deadline;
  let requestSignal;
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    deadline = delay;
    return nativeSetTimeout(callback, 5);
  });
  useApi(t, async (_, { signal } = {}) => {
    requestSignal = signal;
    if (!signal) throw new Error('No request timeout signal');
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  await assert.rejects(require('../src/_data/sponsors.js')(), /abort|timeout/i);
  assert.equal(requestSignal.aborted, true);
  assert.ok(deadline > 0 && deadline <= 30000, 'Build requests must time out within 30 seconds');
});
