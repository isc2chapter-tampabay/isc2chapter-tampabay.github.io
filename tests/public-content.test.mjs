import test from 'node:test';
import assert from 'node:assert/strict';
import { createDB, seedEvent } from './helpers/db.mjs';
import { onRequest } from '../functions/_middleware.js';
import { onRequestGet as listUpdates } from '../functions/api/updates.js';
import { onRequestPost as createEvent, onRequestPatch as patchEvents, onRequestDelete as deleteEvent } from '../functions/api/events.js';

const context = (DB, path, body, method = 'POST') => ({ env: { DB }, request: new Request(`https://example.org${path}`, body ? { method, body: JSON.stringify(body) } : undefined) });

test('auto-generated news is withdrawn when its event is hidden and removed when deleted', async (t) => {
  const DB = createDB(); t.after(() => DB.close());
  const response = await createEvent(context(DB, '/api/events', { title: 'New meeting', date: '2099-01-01', type: 'chapter', autoPostUpdate: true }));
  const { id } = await response.json();
  assert.equal((await (await listUpdates(context(DB, '/api/updates'))).json()).length, 1);
  await patchEvents(context(DB, '/api/events', { ids: [id], changes: { hidden: true } }, 'PATCH'));
  assert.deepEqual(await (await listUpdates(context(DB, '/api/updates'))).json(), []);
  assert.equal((await (await listUpdates(context(DB, '/api/updates?all=1'))).json()).length, 1);
  await deleteEvent(context(DB, `/api/events?id=${id}`));
  assert.deepEqual(await (await listUpdates(context(DB, '/api/updates?all=1'))).json(), []);
});

test('public HTML fails closed when live visibility cannot be checked', async () => {
  const response = await onRequest({ request: new Request('https://example.org/'), env: {}, next: async () => new Response('<p>stale draft</p>', { headers: { 'content-type': 'text/html' } }) });
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes('stale draft'), false);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('private auth denials cannot be cached', async () => {
  const response = await onRequest({ request: new Request('https://example.org/admin/'), env: {}, next: async () => new Response('must not run') });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('public non-HTML responses do not query page visibility', async () => {
  const response = await onRequest({ request: new Request('https://example.org/api/events'), env: {}, next: async () => Response.json([]) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});

test('live visibility excludes hidden, detached draft, deleted, unpublished, and expired content', async (t) => {
  const { publicContentIds } = await import('../functions/_lib/public-content.js');
  const DB = createDB(); t.after(() => DB.close());
  seedEvent(DB, { id: 'visible' });
  seedEvent(DB, { id: 'hidden', hidden: 1 });
  DB.sqlite.exec(`INSERT INTO presentations(id,title,date,event,event_id,hidden) VALUES
    ('shown','Shown','2099-01-01','Visible','visible',0),
    ('parent-hidden','Hidden','2099-01-01','Hidden','hidden',0),
    ('own-hidden','Hidden','2099-01-01','Visible','visible',1),
    ('detached-hidden','Hidden','2099-01-01','Deleted',NULL,1),
    ('standalone','Shown','2099-01-01','Standalone',NULL,0)`);
  DB.sqlite.exec(`INSERT INTO updates(id,title,date,event_id,published,expires_at) VALUES
    ('shown','Shown','2099-01-01','visible',1,NULL),
    ('parent-hidden','Hidden','2099-01-01','hidden',1,NULL),
    ('draft','Hidden','2099-01-01',NULL,0,NULL),
    ('expired','Hidden','2099-01-01',NULL,1,'2000-01-01'),
    ('standalone','Shown','2099-01-01',NULL,1,NULL)`);
  const ids = await publicContentIds(DB);
  assert.deepEqual([...ids.event], ['visible']);
  assert.deepEqual([...ids.presentation].sort(), ['shown', 'standalone']);
  assert.deepEqual([...ids.update].sort(), ['shown', 'standalone']);
  assert.equal(ids.event.has('deleted'), false);
});

test('HEAD checks current visibility, strips conditional requests, and prevents HTML caching', async (t) => {
  const DB = createDB(); t.after(() => DB.close());
  let forwarded;
  const response = await onRequest({ request: new Request('https://example.org/resources/', { method: 'HEAD', headers: { 'if-none-match': 'old-etag', 'if-modified-since': 'yesterday' } }), env: { DB }, next: async (request) => {
    forwarded = request;
    return new Response(null, { headers: { 'content-type': 'text/html', etag: 'old-etag' } });
  } });
  assert.equal(response.status, 200);
  assert.equal(forwarded.headers.has('if-none-match'), false);
  assert.equal(forwarded.headers.has('if-modified-since'), false);
  assert.equal(response.headers.has('etag'), false);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy-report-only'), /challenges.cloudflare.com/);
});

test('HEAD fails closed on database errors without returning a stale body', async () => {
  const response = await onRequest({ request: new Request('https://example.org/', { method: 'HEAD' }), env: { DB: { prepare() { throw new Error('offline'); } } }, next: async () => new Response(null, { headers: { 'content-type': 'text/html' } }) });
  assert.equal(response.status, 503);
  assert.equal(await response.text(), '');
});

test('localhost static development remains available without a database binding', async () => {
  const response = await onRequest({ request: new Request('http://localhost:8080/'), env: {}, next: async () => new Response('<p>Local preview</p>', { headers: { 'content-type': 'text/html' } }) });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '<p>Local preview</p>');
});
