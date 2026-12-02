import test from 'node:test';
import assert from 'node:assert/strict';
import { createDB, seedEvent } from './helpers/db.mjs';
import { onRequestGet as events } from '../functions/api/events.js';
import { onRequestGet as updates } from '../functions/api/updates.js';
import { onRequestGet as sponsors } from '../functions/api/sponsors.js';
import { onRequestGet as roles } from '../functions/api/volunteer-roles.js';

for (const [path, handler, table] of [
  ['updates', updates, 'updates'],
  ['sponsors', sponsors, 'sponsors'],
  ['volunteer-roles', roles, 'volunteer_roles'],
]) {
  test(`${path}: database failures return an unavailable response instead of a successful empty feed`, async (t) => {
    const DB = createDB(); t.after(() => DB.close());
    DB.sqlite.exec(`DROP TABLE ${table}`);
    const response = await handler({ env: { DB }, request: new Request(`https://example.org/api/${path}`) });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(Array.isArray(await response.json()), false);
  });
  test(`${path}: genuine empty results remain a successful empty feed`, async (t) => {
    const DB = createDB(); t.after(() => DB.close());
    const response = await handler({ env: { DB }, request: new Request(`https://example.org/api/${path}`) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  });
}

for (const table of ['presentations', 'event_sponsors', 'rsvps']) {
  test(`events: failure reading ${table} cannot return partial event data`, async (t) => {
    const DB = createDB(); t.after(() => DB.close());
    seedEvent(DB);
    DB.sqlite.exec(`DROP TABLE ${table}`);
    const response = await events({ env: { DB }, request: new Request('https://example.org/api/events') });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(Array.isArray(await response.json()), false);
  });
}
