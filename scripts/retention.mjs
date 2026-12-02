import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Proposed values only. This file does not approve or schedule deletion.
export const proposedPolicy = Object.freeze({
  approved: false,
  accommodationNotesDays: 30,
  rsvpDays: 365,
  archivedRequestsDays: 365
});

export function buildRetentionPlan(policy, asOf = 'now') {
  if (!policy || typeof policy !== 'object' || typeof policy.approved !== 'boolean') {
    throw new Error('Policy must include an approved boolean.');
  }
  for (const key of ['accommodationNotesDays', 'rsvpDays', 'archivedRequestsDays']) {
    if (!Number.isSafeInteger(policy[key]) || policy[key] < proposedPolicy[key]) {
      throw new Error(`Policy ${key} must be an integer of at least ${proposedPolicy[key]} days.`);
    }
  }
  if (Object.keys(policy).some(key => !Object.hasOwn(proposedPolicy, key))) throw new Error('Unknown policy field.');
  if (asOf !== 'now' && (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf)) || new Date(asOf).toISOString().slice(0, 10) !== asOf)) {
    throw new Error('Invalid retention reference date.');
  }
  // Event dates are local calendar dates. Waiting past the cutoff day keeps
  // multi-day and future events, and avoids deleting before the last day ends.
  const expiredEvent = days => `event_id IN (SELECT id FROM events WHERE date(date) < date('${asOf}', '-${days} days') AND date(COALESCE(NULLIF(end_date, ''), date)) < date('${asOf}', '-${days} days'))`;
  const oldArchive = `status = 'archived' AND archived_at IS NOT NULL AND datetime(archived_at) <= datetime('${asOf}', '-${policy.archivedRequestsDays} days')`;
  const actions = [
    { label: 'RSVP accommodation notes to clear', table: 'rsvps', where: `notes IS NOT NULL AND notes != '' AND ${expiredEvent(policy.accommodationNotesDays)}`, update: 'UPDATE rsvps SET notes = NULL' },
    { label: 'Expired RSVP records to delete', table: 'rsvps', where: expiredEvent(policy.rsvpDays) },
    { label: 'Archived mentorship requests to delete', table: 'mentorship_requests', where: oldArchive },
    { label: 'Archived volunteer applications to delete', table: 'volunteer_applications', where: oldArchive },
    { label: 'Archived sponsor inquiries to delete', table: 'sponsor_inquiries', where: oldArchive }
  ];
  return {
    counts: actions.map(action => ({ label: action.label, sql: `SELECT COUNT(*) AS count FROM ${action.table} WHERE ${action.where};` })),
    cleanupSql: actions.map(action => `${action.update || `DELETE FROM ${action.table}`} WHERE ${action.where};`).join('\n')
  };
}

function main(args) {
  let apply = false;
  let remote = false;
  let dryRun = false;
  let policyPath;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--apply') apply = true;
    else if (args[i] === '--remote') remote = true;
    else if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--policy' && args[i + 1] && !args[i + 1].startsWith('--')) policyPath = args[++i];
    else throw new Error(`Unknown or incomplete option: ${args[i]}`);
  }
  if (apply && dryRun) throw new Error('Choose either --apply or --dry-run.');
  if (apply && !remote) throw new Error('Applying retention requires explicit --remote.');
  if (remote && !apply) throw new Error('--remote requires --apply; dry runs never contact a database.');
  if (apply && !policyPath) throw new Error('Applying retention requires an explicitly configured --policy file.');
  const policy = policyPath ? JSON.parse(readFileSync(policyPath, 'utf8')) : proposedPolicy;
  const plan = buildRetentionPlan(policy);
  if (!apply) {
    console.log('-- Retention dry run. Proposed policy is inactive; this command makes no database connection.');
    for (const count of plan.counts) console.log(`-- ${count.label}\n${count.sql}\n`);
    return;
  }
  if (policy.approved !== true) throw new Error('Retention policy must be approved before applying it.');
  const directory = mkdtempSync(join(tmpdir(), 'isc2-retention-'));
  try {
    const filename = join(directory, 'cleanup.sql');
    writeFileSync(filename, plan.cleanupSql, { mode: 0o600 });
    const result = spawnSync('npx', ['--no-install', 'wrangler', 'd1', 'execute', 'isc2-tampa-db', '--remote', '--file', filename], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Retention command failed (exit ${result.status ?? 'unknown'}). Inspect the database before retrying.`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
