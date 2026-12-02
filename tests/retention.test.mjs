import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDB, seedEvent } from './helpers/db.mjs';
import { proposedPolicy, buildRetentionPlan } from '../scripts/retention.mjs';

const script = fileURLToPath(new URL('../scripts/retention.mjs', import.meta.url));
const approved = { ...proposedPolicy, approved: true };

test('retention deletes only expired records and clears notes after the event end', () => {
  const db = createDB();
  try {
    for (const [id, date, end_date] of [
      ['old', '2024-01-01', null], ['notes', '2026-10-01', null],
      ['recent', '2026-11-15', null], ['future', '2027-01-01', null],
      ['ongoing', '2024-01-01', '2027-01-01']
    ]) {
      seedEvent(db, { id, date, end_date });
      db.sqlite.prepare('INSERT INTO rsvps (id,event_id,name,email,notes) VALUES (?,?,?,?,?)').run(id,id,'Person',`${id}@example.org`,'Accommodation details');
    }
    for (const table of ['mentorship_requests', 'volunteer_applications']) {
      const typeColumn = table === 'mentorship_requests' ? 'role' : 'role_name';
      for (const [id, status, archived_at] of [['old','archived','2025-01-01'],['recent','archived','2026-11-01'],['active','new',null],['unknown','archived',null]]) {
        db.sqlite.prepare(`INSERT INTO ${table} (id,name,email,${typeColumn},status,created_at,archived_at) VALUES (?,?,?,?,?,?,?)`).run(id,'Person',`${id}@example.org`,table === 'mentorship_requests' ? 'mentor' : 'Volunteer',status,'2020-01-01',archived_at);
      }
    }
    for (const [id, status, archived_at] of [['old','archived','2025-01-01'],['recent','archived','2026-11-01'],['active','new',null],['unknown','archived',null]]) {
      db.sqlite.prepare('INSERT INTO sponsor_inquiries (id,company,name,email,tier,status,created_at,archived_at) VALUES (?,?,?,?,?,?,?,?)').run(id,'Company','Person',`${id}@example.org`,'supporter',status,'2020-01-01',archived_at);
    }
    const plan = buildRetentionPlan(approved, '2026-12-01');
    const counts = plan.counts.map(({ sql }) => db.sqlite.prepare(sql).get().count);
    assert.deepEqual(counts, [2,1,1,1,1]);
    db.sqlite.exec(plan.cleanupSql);
    assert.deepEqual(db.sqlite.prepare('SELECT id FROM rsvps ORDER BY id').all().map(row => row.id), ['future','notes','ongoing','recent']);
    assert.equal(db.sqlite.prepare("SELECT notes FROM rsvps WHERE id='notes'").get().notes, null);
    assert.equal(db.sqlite.prepare("SELECT notes FROM rsvps WHERE id='future'").get().notes, 'Accommodation details');
    assert.equal(db.sqlite.prepare("SELECT notes FROM rsvps WHERE id='ongoing'").get().notes, 'Accommodation details');
    for (const table of ['mentorship_requests','volunteer_applications','sponsor_inquiries']) {
      assert.deepEqual(db.sqlite.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map(row => row.id), ['active','recent','unknown']);
    }
  } finally { db.close(); }
});

test('invalid or shorter-than-proposed policy periods are rejected', () => {
  for (const [key, value] of [['accommodationNotesDays',29], ['rsvpDays',364], ['archivedRequestsDays',364], ['rsvpDays',-1], ['rsvpDays',Infinity], ['rsvpDays','365'], ['rsvpDays',365.5]]) {
    assert.throws(() => buildRetentionPlan({ ...approved, [key]: value }), /policy|days|integer/i);
  }
  assert.throws(() => buildRetentionPlan({ ...approved, approved: 'yes' }), /approved/i);
});

test('default CLI dry run emits only count SQL and makes no local changes or Wrangler call', () => {
  const directory = mkdtempSync(join(tmpdir(), 'retention-dry-test-'));
  try {
    const result = spawnSync(process.execPath, [script], { cwd: directory, env: { ...process.env, PATH: '' }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /SELECT COUNT/);
    assert.doesNotMatch(result.stdout, /^\s*(?:DELETE|UPDATE)\s/im);
    assert.match(result.stdout, /proposed|inactive/i);
    assert.deepEqual(readdirSync(directory), []);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('CLI cannot apply without both explicit remote intent and an approved configured policy', () => {
  const directory = mkdtempSync(join(tmpdir(), 'retention-policy-test-'));
  try {
    const policy = join(directory, 'policy.json');
    writeFileSync(policy, JSON.stringify(proposedPolicy));
    for (const args of [['--apply'], ['--apply','--remote'], ['--apply','--remote','--policy',policy], ['--apply','--remote','--dry-run','--policy',policy]]) {
      const result = spawnSync(process.execPath, [script,...args], { env: { ...process.env, PATH: '' }, encoding: 'utf8' });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /policy|approved|remote|dry.run/i);
      assert.doesNotMatch(result.stderr, /ENOENT|spawn/);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('retention migration gives already archived requests a new retention clock', () => {
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8').replaceAll('  archived_at TEXT,\n', '');
  const db = createDB(schema);
  try {
    db.sqlite.exec("INSERT INTO mentorship_requests(id,name,email,role,status,created_at) VALUES('old','Person','p@example.org','mentor','archived','2020-01-01'),('active','Person','a@example.org','mentor','new','2020-01-01')");
    db.sqlite.exec("INSERT INTO volunteer_applications(id,name,email,role_name,status,created_at) VALUES('old','Person','p@example.org','Volunteer','archived','2020-01-01')");
    db.sqlite.exec(readFileSync(new URL('../migrations/010_retention_timestamps.sql', import.meta.url), 'utf8'));
    assert.ok(db.sqlite.prepare("SELECT archived_at FROM mentorship_requests WHERE id='old'").get().archived_at > '2026-01-01');
    assert.equal(db.sqlite.prepare("SELECT archived_at FROM mentorship_requests WHERE id='active'").get().archived_at, null);
    assert.ok(db.sqlite.prepare("SELECT archived_at FROM volunteer_applications WHERE id='old'").get().archived_at > '2026-01-01');
  } finally { db.close(); }
});
