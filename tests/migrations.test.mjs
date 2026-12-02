import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDB, seedEvent } from './helpers/db.mjs';

test('security migrations upgrade the previous schema without losing records', t => {
  const old = createDB(readFileSync(new URL('./fixtures/schema-before-security.sql', import.meta.url), 'utf8'));
  const fresh = createDB(); t.after(() => { old.close(); fresh.close(); });
  seedEvent(old);
  old.sqlite.exec("INSERT INTO rsvps(id,event_id,name,email,notes) VALUES ('existing','event-1','Guest','guest@example.invalid','Entrance assistance')");
  for (const filename of ['007_presentation_visibility.sql', '008_attendance_and_form_limits.sql', '009_linked_updates.sql', '010_retention_timestamps.sql', '011_sponsor_inquiries.sql']) {
    old.sqlite.exec(readFileSync(new URL(`../migrations/${filename}`, import.meta.url), 'utf8'));
  }
  for (const table of ['events', 'presentations', 'rsvps', 'updates', 'form_rate_limits', 'mentorship_requests', 'volunteer_applications', 'sponsor_inquiries']) {
    const columns = db => db.sqlite.prepare(`PRAGMA table_info(${table})`).all().map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, dflt_value, pk })).sort((a, b) => a.name.localeCompare(b.name));
    assert.deepEqual(columns(old), columns(fresh), table);
  }
  const row = old.sqlite.prepare('SELECT name,notes,attended,attended_at FROM rsvps').get();
  assert.deepEqual({ ...row }, { name: 'Guest', notes: 'Entrance assistance', attended: 0, attended_at: null });
  assert.deepEqual(old.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
});
