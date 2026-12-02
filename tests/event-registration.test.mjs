import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
test('shared event policy routes conferences and direct registration away from chapter RSVP', () => {
  const policy = require('../src/js/event-policy.js');
  assert.equal(policy.registration({ title: 'BSides Tampa 2027', type: 'community', rsvp_enabled: 1 }).kind, 'external');
  assert.equal(policy.registration({ type: 'chapter', registerUrl: 'https://example.org/tickets' }).url, 'https://example.org/tickets');
  assert.equal(policy.registration({ type: 'chapter', rsvpEnabled: false }).kind, 'closed');
  assert.equal(policy.registration({ type: 'chapter', date: '2099-01-01', rsvp_enabled: 1 }).kind, 'rsvp');
});
test('registration links reject active schemes and dates use Tampa time', () => {
  const policy = require('../src/js/event-policy.js');
  assert.equal(policy.registration({ type: 'community', title: 'BSides Tampa', url: 'javascript:alert(1)' }).url, 'https://bsidestampa.net/');
  assert.equal(policy.registration({ type: 'chapter', register_url: 'javascript:alert(1)' }).kind, 'closed');
  assert.equal(policy.registration({ type: 'chapter', date: '2026-12-01' }, new Date('2026-12-02T03:00:00Z')).kind, 'rsvp');
  assert.equal(policy.registration({ type: 'chapter', date: '2026-12-01' }, new Date('2026-12-02T06:00:00Z')).kind, 'closed');
});
