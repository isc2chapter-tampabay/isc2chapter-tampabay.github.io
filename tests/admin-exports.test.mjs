import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/admin/admin.js', import.meta.url), 'utf8');
const event = { id: 12, title: 'Chapter meeting', date: '2026-12-01', cpe_credits: '4 CPEs' };
const attendee = { id: 1, name: 'Alex', email: 'alex@example.org', is_member: 1, isc2_id: '00123', notes: '', created_at: '2026-12-01', attended: 1, attended_at: '2026-12-01' };

function setup(rows = [], options = {}) {
  const state = { blobs: [], confirmations: [], messages: [], requests: [] };
  function node(tag, attrs, ...children) {
    return { tag, attrs: attrs || {}, value: attrs?.value || '', checked: Boolean(attrs?.checked), listeners: {}, addEventListener(type, listener) { this.listeners[type] = listener; }, children: children.flat().filter(Boolean),
      appendChild(child) { this.children.push(child); },
      replaceChildren(...items) { this.children = items; },
      setAttribute(key, value) { this.attrs[key] = value; },
      focus() {}, click() {}, remove() {} };
  }
  const context = vm.createContext({
    document: { addEventListener() {}, createElement: (tag) => node(tag), body: node('body') },
    Blob, URL: { createObjectURL(blob) { state.blobs.push(blob); return 'blob:test'; }, revokeObjectURL() {} },
    setTimeout() {},
    confirm(message) { state.confirmations.push(message); return options.confirm !== false; },
    async fetch(url, init) {
      state.requests.push({ url, init });
      if (init?.method === 'PUT') return { ok: !options.saveFails, json: async () => ({ success: true }) };
      return { ok: true, json: async () => rows.map((row) => ({ ...row })) };
    }
  });
  vm.runInContext(source, context);
  context.el = node;
  context.openModal = (_, content) => { state.content = content; };
  context.toast = (message) => state.messages.push(message);
  context.loadEvents = async () => {};
  function find(label, item = state.content) {
    if (item?.tag === 'button' && item.children.includes(label)) return item;
    for (const child of item?.children || []) {
      if (typeof child === 'object') { const found = find(label, child); if (found) return found; }
    }
  }
  return { context, state, find, node, async open(ev = event) { await context.showRsvpsModal(ev); }, async click(label) {
    const button = find(label);
    assert.ok(button, `Missing ${label} button`);
    await button.attrs.onclick();
  } };
}

test('CSV quotes separators and neutralizes formulas behind whitespace and control characters', async () => {
  const app = setup();
  app.context.downloadCsv('test.csv', ['Name'], [[' =1+1'], ['\t@SUM(1,2)'], ['\u0000\r-1'], ['\u200b+1'], ['"Name", Esq.'], ['ordinary']]);
  assert.equal(await app.state.blobs[0].text(), '"Name"\r\n"\' =1+1"\r\n"\'\t@SUM(1,2)"\r\n"\'\u0000\r-1"\r\n"\'\u200b+1"\r\n"""Name"", Esq."\r\n"ordinary"');
});

test('CPE export includes confirmed attendees with numeric IDs and reviews exclusions and credits', async () => {
  const app = setup([attendee, { ...attendee, id: 2, name: 'No show', attended: 0 }, { ...attendee, id: 3, isc2_id: '=123' }]);
  await app.open();
  await app.click('Export ISC2 CPE Roster');
  assert.equal(app.state.confirmations.length, 1);
  assert.match(app.state.confirmations[0], /1 attendee/);
  assert.match(app.state.confirmations[0], /2 excluded/);
  assert.match(app.state.confirmations[0], /4 CPE/);
  assert.equal(await app.state.blobs[0].text(), '"ISC2 Member ID","Full Name","Email","Event","Event Date","CPE Credits"\r\n"00123","Alex","alex@example.org","Chapter meeting","2026-12-01","4"');
});

for (const credits of [null, '', 'TBA', '0', '-1', '4 + 2', '4 hours', '4 CPEs extra', Infinity]) {
  test(`CPE export refuses missing or invalid credits: ${credits}`, async () => {
    const app = setup([attendee]);
    await app.open({ ...event, cpe_credits: credits });
    await app.click('Export ISC2 CPE Roster');
    assert.equal(app.state.blobs.length, 0);
    assert.ok(app.state.messages.some((message) => /credit/i.test(message)));
  });
}

test('CPE review cancellation prevents downloads', async () => {
  const app = setup([attendee], { confirm: false });
  await app.open({ ...event, cpe_credits: '1.5' });
  await app.click('Export ISC2 CPE Roster');
  assert.equal(app.state.blobs.length, 0);
});

test('attendance saves explicit booleans and enables export only after a successful response', async () => {
  const app = setup([{ ...attendee, attended: 0 }]);
  await app.open();
  await app.click('Mark attended');
  const request = app.state.requests.find((request) => request.init?.method === 'PUT');
  assert.deepEqual(JSON.parse(request.init.body), { id: 1, attended: true });
  assert.ok(app.find('Undo attendance'));
  await app.click('Export ISC2 CPE Roster');
  assert.equal(app.state.blobs.length, 1);
  await app.click('Undo attendance');
  await app.click('Export ISC2 CPE Roster');
  assert.equal(app.state.blobs.length, 1);
});

test('failed attendance save keeps the attendee unconfirmed and export empty', async () => {
  const app = setup([{ ...attendee, attended: 0 }], { saveFails: true });
  await app.open();
  await app.click('Mark attended');
  assert.ok(app.find('Mark attended'));
  await app.click('Export ISC2 CPE Roster');
  assert.equal(app.state.blobs.length, 0);
});

function descendants(item) {
  return [item, ...(item?.children || []).filter((child) => typeof child === 'object').flatMap(descendants)];
}

test('standalone resource editing exposes and submits its explicit hidden state', async () => {
  const app = setup();
  app.context.buildImageUploadField = () => ({ getValue: () => null });
  app.context.buildTagsWidget = () => ({ getTags: () => [] });
  app.context.closeModal = () => {};
  app.context.loadPresentations = async () => {};
  app.context.showPresentationForm();
  const checkbox = descendants(app.state.content).find((item) => item.attrs?.type === 'checkbox');
  assert.ok(checkbox, 'Resource privacy must be editable');
  checkbox.checked = true;
  await app.state.content.listeners.submit({ preventDefault() {} });
  const request = app.state.requests.find((request) => request.init?.method === 'POST');
  assert.equal(JSON.parse(request.init.body).hidden, true);
});

test('editing a resource without changing privacy leaves inherited privacy for the server to preserve', async () => {
  const app = setup();
  app.context.resource = { id: 9, title: 'Talk', event: 'Hidden meeting', event_id: '12', hidden: 0, date: '2026-12-01' };
  vm.runInContext('presentations = [resource]', app.context);
  app.context.buildImageUploadField = () => ({ getValue: () => null });
  app.context.buildTagsWidget = () => ({ getTags: () => [] });
  app.context.closeModal = () => {};
  app.context.loadPresentations = async () => {};
  app.context.showPresentationForm(9);
  await app.state.content.listeners.submit({ preventDefault() {} });
  const request = app.state.requests.find((request) => request.init?.method === 'PUT');
  assert.equal(Object.hasOwn(JSON.parse(request.init.body), 'hidden'), false);
});

test('an explicit privacy change can publish a previously hidden resource', async () => {
  const app = setup();
  app.context.resource = { id: 9, title: 'Talk', event: 'Meeting', event_id: null, hidden: 1, date: '2026-12-01' };
  vm.runInContext('presentations = [resource]', app.context);
  app.context.buildImageUploadField = () => ({ getValue: () => null });
  app.context.buildTagsWidget = () => ({ getTags: () => [] });
  app.context.closeModal = () => {};
  app.context.loadPresentations = async () => {};
  app.context.showPresentationForm(9);
  const checkbox = descendants(app.state.content).find((item) => item.attrs?.type === 'checkbox');
  assert.equal(checkbox.checked, true);
  checkbox.checked = false;
  if (checkbox.listeners.change) checkbox.listeners.change();
  await app.state.content.listeners.submit({ preventDefault() {} });
  const request = app.state.requests.find((request) => request.init?.method === 'PUT');
  assert.equal(JSON.parse(request.init.body).hidden, false);
});
