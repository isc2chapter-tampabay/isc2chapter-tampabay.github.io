import test from 'node:test';
import assert from 'node:assert/strict';
import { createDB } from './helpers/db.mjs';
import { readFileSync } from 'node:fs';
import { onRequestDelete as deleteEvent, onRequestGet as listEvents } from '../functions/api/events.js';
import { onRequestGet as listPresentations, onRequestPut as savePresentation, onRequestPost as createPresentation } from '../functions/api/presentations.js';

function fixture(t) {
  const DB = createDB();
  const { sqlite } = DB;
  t.after(() => DB.close());
  sqlite.exec("INSERT INTO events(id,title,date,start_time,end_time,location,type,hidden) VALUES ('draft','Draft','2026-12-01','TBA','TBA','TBA','chapter',1), ('public','Public','2026-12-02','TBA','TBA','TBA','chapter',0)");
  sqlite.exec("INSERT INTO presentations(id,title,speaker,date,event,event_id) VALUES ('private','Secret talk','','2026-12-01','Draft','draft'), ('public','Public talk','','2026-12-02','Public','public')");
  const context = (url, body) => ({ env: { DB }, request: new Request(`https://example.org${url}`, body ? { method: 'PUT', body: JSON.stringify(body) } : undefined) });
  return { sqlite, DB, context };
}

test('deleting a draft keeps detached resources private while public resources remain visible', async (t) => {
  const { context, sqlite } = fixture(t);
  await deleteEvent(context('/api/events?id=draft'));
  const rows = await (await listPresentations(context('/api/presentations'))).json();
  assert.deepEqual(rows.map((r) => r.id), ['public']);
  assert.equal(sqlite.prepare("SELECT event_id FROM presentations WHERE id='private'").get().event_id, null);
  const admin = await (await listPresentations(context('/api/presentations?all=1'))).json();
  assert.equal(admin.find((row) => row.id === 'private').hidden, 1);
});

test('saving a linked resource without eventId preserves its hidden parent', async (t) => {
  const { context, sqlite } = fixture(t);
  await savePresentation(context('/api/presentations', { id: 'private', title: 'Edited', date: '2026-12-01', event: 'Draft' }));
  assert.equal(sqlite.prepare("SELECT event_id FROM presentations WHERE id='private'").get().event_id, 'draft');
  assert.deepEqual((await (await listPresentations(context('/api/presentations'))).json()).map((p) => p.id), ['public']);
});

test('detaching from a draft remains private until visibility is explicitly changed', async (t) => {
  const { context } = fixture(t);
  const body = { id: 'private', title: 'Edited', date: '2026-12-01', event: 'Draft', eventId: null };
  await savePresentation(context('/api/presentations', body));
  assert.deepEqual((await (await listPresentations(context('/api/presentations'))).json()).map((p) => p.id), ['public']);
  await savePresentation(context('/api/presentations', { ...body, hidden: false }));
  assert.equal((await (await listPresentations(context('/api/presentations'))).json()).length, 2);
});

test('hiding an individual resource excludes it from the library and public event enrichment', async (t) => {
  const { context } = fixture(t);
  await savePresentation(context('/api/presentations', { id: 'public', title: 'Public talk', date: '2026-12-02', event: 'Public', eventId: 'public', hidden: true }));
  assert.deepEqual(await (await listPresentations(context('/api/presentations'))).json(), []);
  const events = await (await listEvents(context('/api/events'))).json();
  assert.deepEqual(events[0].presentations, []);
  const adminEvents = await (await listEvents(context('/api/events?all=1'))).json();
  assert.equal(adminEvents.find((event) => event.id === 'public').presentations.length, 1);
});

test('event deletion rolls back privacy changes when deletion fails', async (t) => {
  const { context, sqlite } = fixture(t);
  sqlite.exec("CREATE TRIGGER block_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'blocked'); END");
  await assert.rejects(deleteEvent(context('/api/events?id=draft')));
  assert.equal(sqlite.prepare("SELECT event_id FROM presentations WHERE id='private'").get().event_id, 'draft');
});

test('publishing a parent publishes inherited resources and preserves individually hidden resources', async (t) => {
  const { context, sqlite } = fixture(t);
  sqlite.exec("UPDATE events SET hidden=0 WHERE id='draft'");
  assert.equal((await (await listPresentations(context('/api/presentations?event_id=draft'))).json()).length, 1);
  await savePresentation(context('/api/presentations', { id: 'private', title: 'Edited', date: '2026-12-01', event: 'Draft', hidden: true }));
  assert.deepEqual(await (await listPresentations(context('/api/presentations?event_id=draft'))).json(), []);
});

test('new standalone resources can be saved as drafts and ordinary saves preserve that choice', async (t) => {
  const { context } = fixture(t);
  const fields = { title: 'Draft resource', date: '2026-12-01', event: 'Standalone', hidden: true };
  const created = await (await createPresentation(context('/api/presentations', fields))).json();
  assert.equal(created.hidden, 1);
  await savePresentation(context('/api/presentations', { id: created.id, title: 'Renamed draft', date: fields.date, event: fields.event }));
  assert.deepEqual((await (await listPresentations(context('/api/presentations'))).json()).map((p) => p.id), ['public']);
});

test('deleting a public event preserves public standalone resources', async (t) => {
  const { context } = fixture(t);
  await deleteEvent(context('/api/events?id=public'));
  const rows = await (await listPresentations(context('/api/presentations'))).json();
  assert.deepEqual(rows.map((row) => row.id), ['public']);
  assert.equal(rows[0].event_id, null);
});

test('migration retains inherited privacy and leaves public resources visible', async (t) => {
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8').replace('  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),\n', '');
  const DB = createDB(schema);
  t.after(() => DB.close());
  DB.sqlite.exec("INSERT INTO events(id,title,date,start_time,end_time,location,type,hidden) VALUES ('draft','Draft','2026-12-01','TBA','TBA','TBA','chapter',1)");
  DB.sqlite.exec("INSERT INTO presentations(id,title,date,event,event_id) VALUES ('private','Draft','2026-12-01','Draft','draft'), ('public','Public','2026-12-01','Standalone',NULL)");
  DB.sqlite.exec(readFileSync(new URL('../migrations/007_presentation_visibility.sql', import.meta.url), 'utf8'));
  const response = await listPresentations({ env: { DB }, request: new Request('https://example.org/api/presentations') });
  assert.deepEqual((await response.json()).map((row) => row.id), ['public']);
});

test('event announcements exclude hidden resources while the admin response retains them', async (t) => {
  const { context, sqlite } = fixture(t);
  sqlite.exec("UPDATE presentations SET hidden=1 WHERE id='public'");
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return new Response(null, { status: 204 });
  });
  const { onRequestPut } = await import('../functions/api/events.js');
  const requestContext = context('/api/events', { id: 'public', title: 'Public', date: '2026-12-02', type: 'chapter', postToDiscord: true });
  requestContext.env.DISCORD_WEBHOOK_URL = 'https://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz';
  const result = await (await onRequestPut(requestContext)).json();
  assert.equal(sent.length, 1);
  assert.equal(JSON.stringify(sent).includes('Public talk'), false);
  assert.equal(result.presentations.length, 1);
});
