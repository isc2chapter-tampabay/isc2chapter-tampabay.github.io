const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Point PLAYWRIGHT_MODULE at an existing Playwright installation to run browser checks.
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')); } catch {}
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
async function fixture(t, { scripts = true, observer = true, events } = {}) {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'application/json', body: '[]' }));
  const base = read('src/_includes/base.njk');
  const overlays = base.slice(base.indexOf('  <!-- Shared Image'), base.indexOf('  <!-- Subtle Site Toast'));
  await page.setContent(`<style>${read('src/css/style.css')}</style><main id="main-content"><button id="opener" class="js-open-rsvp" data-event-id="1">RSVP</button><button id="flyer" class="js-open-lightbox" data-src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E">Flyer</button><button id="command" class="js-open-cmd">Search</button><button id="terminal" class="js-open-cli">Terminal</button><section class="animate-on-scroll">Visible content</section></main>${overlays}`);
  if (!observer) await page.evaluate(() => { window.IntersectionObserver = undefined; });
  if (observer === 'stalled') await page.evaluate(() => {
    window.IntersectionObserver = class { observe() {} disconnect() {} };
  });
  if (observer === 'throws') await page.evaluate(() => {
    window.IntersectionObserver = class { observe() { throw new Error('Observer unavailable'); } disconnect() {} };
  });
  if (events) {
    await page.evaluate(events => {
      document.getElementById('main-content').insertAdjacentHTML('beforeend', '<div id="home-events-dynamic"></div><div id="events-dynamic"></div>');
      window.fetch = async url => ({ ok: true, json: async () => url === '/api/events' ? events : [] });
    }, events);
  }
  if (scripts) {
    await page.addScriptTag({ content: read('src/js/event-policy.js') });
    if (fs.existsSync(path.join(root, 'src/js/dialogs.js'))) await page.addScriptTag({ content: read('src/js/dialogs.js') });
    await page.addScriptTag({ content: read('src/js/dynamic.js') });
    await page.evaluate(() => document.dispatchEvent(new Event('DOMContentLoaded')));
    await page.addScriptTag({ content: read('src/js/ux-extras.js') });
  }
  return page;
}
const browserTest = (name, fn) => test(name, { skip: !chromium && 'Set PLAYWRIGHT_MODULE to an installed Playwright module' }, fn);

browserTest('scroll content is visible without JavaScript', async t => {
  const page = await fixture(t, { scripts: false });
  assert.equal(await page.locator('.animate-on-scroll').evaluate(el => getComputedStyle(el).opacity), '1');
});
browserTest('scroll content remains visible when IntersectionObserver is unavailable', async t => {
  const page = await fixture(t, { observer: false });
  assert.equal(await page.locator('.animate-on-scroll').evaluate(el => getComputedStyle(el).opacity), '1');
});
browserTest('RSVP contains tab focus, makes background inert and restores its opener', async t => {
  const page = await fixture(t);
  await page.click('#opener');
  assert.equal(await page.locator('#main-content').evaluate(el => el.inert), true);
  await page.focus('#rsvp-submit-btn');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'site-modal-close');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'rsvp-submit-btn');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'opener');
  assert.equal(await page.locator('#main-content').evaluate(el => el.inert), false);
});
browserTest('lightbox and terminal focus their controls and restore their triggers', async t => {
  const page = await fixture(t);
  for (const [trigger, overlay] of [['flyer', 'image-lightbox'], ['terminal', 'cli-overlay']]) {
    await page.click('#' + trigger);
    assert.equal(await page.locator('#' + overlay).evaluate(el => el.contains(document.activeElement)), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), trigger);
  }
});
browserTest('nested command palette restores RSVP and terminal switching keeps the original opener', async t => {
  const page = await fixture(t);
  await page.click('#opener');
  await page.keyboard.press('Control+k');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'cmd-input');
  assert.equal(await page.locator('#rsvp-modal').evaluate(el => el.hidden), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#rsvp-modal').evaluate(el => el.hidden), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'rsvp-name');
  await page.keyboard.press('Escape');
  await page.click('#command');
  await page.fill('#cmd-input', 'whoami');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'cli-input');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'command');
});
browserTest('a hidden dialog synchronizes focus and a successful RSVP moves focus to confirmation', async t => {
  const page = await fixture(t);
  await page.click('#opener');
  await page.evaluate(() => { document.getElementById('rsvp-modal').hidden = true; });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'opener');
  await page.click('#opener');
  await page.fill('#rsvp-name', 'Test Guest');
  await page.fill('#rsvp-email', 'test@example.com');
  await page.evaluate(() => { window.fetch = async () => ({ ok: true, json: async () => ({ ok: true, message: 'Confirmed' }) }); });
  await page.click('#rsvp-submit-btn');
  await page.waitForSelector('.subscribe-success');
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains('subscribe-success')), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Done');
});

browserTest('observer failures and missing callbacks cannot leave cards invisible', async t => {
  for (const observer of ['throws', 'stalled']) {
    const page = await fixture(t, { observer });
    if (observer === 'stalled') {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.animate-on-scroll')).opacity === '0');
    }
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.animate-on-scroll')).opacity === '1');
    assert.equal(await page.locator('.animate-on-scroll').evaluate(el => getComputedStyle(el).opacity), '1');
  }
});
browserTest('closing a dialog preserves existing inert state and handles removed openers', async t => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const region = document.createElement('aside');
    region.id = 'already-inert';
    region.inert = true;
    document.body.append(region);
    document.body.style.overflow = 'clip';
  });
  await page.click('#opener');
  await page.evaluate(() => document.getElementById('opener').remove());
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
  assert.equal(await page.locator('#already-inert').evaluate(el => el.inert), true);
  assert.equal(await page.evaluate(() => document.body.style.overflow), 'clip');
});

browserTest('hydrated chapter events offer RSVP while conference and organizer registrations stay external', async t => {
  const cases = [
    { type: 'chapter', title: 'Chapter meeting', expectedRsvp: 1 },
    { type: 'community', title: 'BSides Tampa 2099', expectedRsvp: 0, url: 'https://bsidestampa.net/', note: 'A chapter RSVP is not a conference ticket.' },
    { type: 'chapter', title: 'Partner registration', register_url: 'https://example.com/register', url: 'https://example.com/register', expectedRsvp: 0, note: 'Registration is handled by the event organizer.' }
  ];
  for (const item of cases) {
    const page = await fixture(t, { events: [{ id: 'future-event', date: '2099-04-17', start_time: '10:00 AM', end_time: '2:00 PM', location: 'Tampa', rsvp_enabled: 1, ...item }] });
    await page.waitForSelector('#events-dynamic .event-card');
    for (const section of ['#home-events-dynamic', '#events-dynamic']) {
      assert.equal(await page.locator(section + ' .js-open-rsvp').count(), item.expectedRsvp);
      if (item.note) {
        assert.equal((await page.locator(section).innerText()).includes(item.note), true);
        assert.equal(await page.locator(section + ' a[href="' + item.url + '"]').count(), 1);
      }
    }
  }
});
