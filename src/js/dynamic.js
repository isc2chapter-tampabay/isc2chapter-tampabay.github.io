// Client-side data fetching from D1 API + interactive UI helpers
// Hydrates Eleventy-rendered fallback HTML with live Cloudflare D1 data

(function () {
  const API = '/api';
  const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  const MONTHS_TITLE = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const MONTHS_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const DAYS_SHORT = ['SUN','MON','TUE','WED','THU','FRI','SAT'];

  let eventsPromise = null;
  let updatesPromise = null;

  function fetchJson(path) {
    return fetch(API + path).then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }
  function getEvents() {
    if (!eventsPromise) eventsPromise = fetchJson('/events');
    return eventsPromise;
  }
  function getUpdates() {
    if (!updatesPromise) updatesPromise = fetchJson('/updates');
    return updatesPromise;
  }

  function parseDate(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function isFuture(dateStr) {
    if (!dateStr) return false;
    const d = parseDate(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return d >= today;
  }
  function isPublishedResource(pres) {
    if (!pres) return false;
    if (pres.slides || pres.video) return true;
    if (!pres.date) return false;
    const d = parseDate(pres.date);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    return d <= today;
  }
  function dateMonth(dateStr) { return MONTHS[parseInt(dateStr.split('-')[1], 10) - 1]; }
  function dateDay(dateStr) { return parseInt(dateStr.split('-')[2], 10); }
  function dateDow(dateStr) { return DAYS_SHORT[parseDate(dateStr).getDay()]; }
  function dateFormatLong(dateStr) {
    const p = dateStr.split('-');
    return MONTHS_LONG[parseInt(p[1], 10) - 1] + ' ' + parseInt(p[2], 10) + ', ' + p[0];
  }
  function eventTypeLabel(type) {
    if (type === 'holiday') return 'Holiday Meeting';
    if (type === 'community') return 'Community Event';
    return 'Chapter Meeting';
  }
  function initials(name) {
    if (!name) return 'TB';
    return String(name).trim().split(/\s+/).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  }
  // Keep in sync with formatEventTime / eventCost in eleventy.config.js
  // Matches the excerpt filter in eleventy.config.js
  function excerpt(text, max = 140) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max + 1);
    const at = cut.lastIndexOf(' ');
    return cut.slice(0, at > max * 0.6 ? at : max).replace(/[\s,;:.!?-]+$/, '') + '\u2026';
  }

  function formatEventTime(ev) {
    const known = (t) => (/^\d/.test(t || '') ? t : '');
    const st = known(ev.startTime || ev.start_time);
    const et = known(ev.endTime || ev.end_time);
    const ed = ev.endDate || ev.end_date;
    if (ed) {
      const day = (d) => `${MONTHS_TITLE[parseInt(d.split('-')[1], 10) - 1]} ${parseInt(d.split('-')[2], 10)}`;
      const range = `${`${day(ev.date)} ${st}`.trim()} – ${`${day(ed)} ${et}`.trim()}`;
      return st || et ? range : `${range} · Times TBA`;
    }
    if (st && et) return `${st} – ${et}`;
    return st ? `Starts ${st}` : 'Time TBA';
  }

  function eventCost(ev) {
    const cost = (ev.cost || '').trim();
    if (!cost || /^(unknown|tba|tbd)\b/i.test(cost)) return { kind: 'unknown', label: 'Cost unknown: check with host' };
    if (/^var(ies|ied|iable)\b/i.test(cost)) return { kind: 'varies', label: `Cost ${cost.charAt(0).toLowerCase() + cost.slice(1)}` };
    return /^free\b/i.test(cost)
      ? { kind: 'free', label: cost.replace(/^free/i, 'FREE') }
      : { kind: 'paid', label: `Cost: ${cost}` };
  }
  function buildCostPill(ev) {
    const cost = eventCost(ev);
    return el('span', { className: `event-cost-pill event-cost-pill--${cost.kind}` }, cost.label);
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'className') node.className = v;
        else if (v != null && v !== false) node.setAttribute(k, v);
      }
    }
    for (const child of children) {
      if (child == null || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else if (Array.isArray(child)) {
        child.forEach((c) => { if (c) node.appendChild(c); });
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function svgNode(markup) {
    const wrap = document.createElement('span');
    wrap.innerHTML = markup;
    return wrap.firstElementChild;
  }

  // ── Lightbox ──
  function initLightbox() {
    const overlay = document.getElementById('image-lightbox');
    const img = document.getElementById('lightbox-img');
    if (!overlay || !img) return;

    function close() {
      window.SiteDialogs.close(overlay);
    }
    overlay.addEventListener('site-dialog-close', () => { img.src = ''; });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('.lightbox-close')) close();
    });
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.js-open-lightbox');
      if (!btn) return;
      const src = btn.dataset.src;
      if (!src) return;
      img.src = src;
      img.alt = btn.dataset.alt || 'Event flyer';
      window.SiteDialogs.open(overlay, { trigger: btn });
    });
  }

  const TIME_RE = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i;

  // ── Add to Calendar (web calendar links + .ics export) ──
  function parse12HourTime(timeStr) {
    const m = String(timeStr || '').trim().match(TIME_RE);
    if (!m) return { hours: 10, minutes: 0 };
    let hours = parseInt(m[1], 10);
    const minutes = parseInt(m[2] || '0', 10);
    const mer = m[3].toUpperCase();
    if (mer === 'PM' && hours !== 12) hours += 12;
    if (mer === 'AM' && hours === 12) hours = 0;
    return { hours, minutes };
  }

  function toIcsLocal(dateStr, timeStr) {
    const [y, mo, d] = dateStr.split('-');
    const { hours, minutes } = parse12HourTime(timeStr);
    const pad = (n) => String(n).padStart(2, '0');
    return `${y}${mo}${d}T${pad(hours)}${pad(minutes)}00`;
  }

  // Events with unannounced times go on calendars as all-day rather than at a made-up hour
  function isAllDay(data) {
    return ![data.startTime, data.endTime].every((t) => TIME_RE.test(String(t || '').trim()));
  }
  function dayAfter(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }

  function icsEscape(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function downloadIcs(data) {
    if (!data.date || !data.title) return;
    const start = toIcsLocal(data.date, data.startTime);
    const end = toIcsLocal(data.endDate || data.date, data.endTime);
    const allDay = isAllDay(data);
    const nowUtc = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const uid = `${data.date}-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@isc2chapter-tampabay.org`;

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ISC2 Tampa Bay Chapter//Website//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${nowUtc}`,
      allDay ? `DTSTART;VALUE=DATE:${data.date.replace(/-/g, '')}` : `DTSTART;TZID=America/New_York:${start}`,
      allDay ? `DTEND;VALUE=DATE:${dayAfter(data.endDate || data.date).replace(/-/g, '')}` : `DTEND;TZID=America/New_York:${end}`,
      `SUMMARY:${icsEscape(data.title)}`,
      `LOCATION:${icsEscape(data.location || '')}`,
      `DESCRIPTION:${icsEscape(data.description || '')}`,
      'END:VEVENT',
      'END:VCALENDAR'
    ];

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.date}-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Event times are always Eastern. Convert to a UTC Date so calendar links are right for visitors in any timezone.
  function easternToUtc(dateStr, timeStr) {
    const [y, mo, d] = dateStr.split('-').map(Number);
    const { hours, minutes } = parse12HourTime(timeStr);
    const wall = Date.UTC(y, mo - 1, d, hours, minutes);
    const offsetAt = (ms) => {
      const p = {};
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', hourCycle: 'h23',
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
      }).formatToParts(new Date(ms)).forEach((part) => { p[part.type] = Number(part.value); });
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
    };
    return new Date(wall - offsetAt(wall - offsetAt(wall)));
  }

  function calendarLinks(data) {
    const start = easternToUtc(data.date, data.startTime);
    let end = easternToUtc(data.endDate || data.date, data.endTime);
    if (end <= start) end = new Date(start.getTime() + 60 * 60 * 1000);
    const iso = (dt) => dt.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const compact = (dt) => iso(dt).replace(/[-:]/g, '');
    const build = (base, params) => base + '?' + Object.entries(params)
      .map(([k, v]) => k + '=' + encodeURIComponent(v || '')).join('&');
    const allDay = isAllDay(data);
    const lastDay = data.endDate || data.date;
    const bare = (d) => d.replace(/-/g, '');
    const outlook = {
      path: '/calendar/action/compose', rru: 'addevent',
      subject: data.title, startdt: allDay ? data.date : iso(start), enddt: allDay ? dayAfter(lastDay) : iso(end),
      ...(allDay ? { allday: 'true' } : {}),
      location: data.location, body: data.description
    };
    return [
      ['Google Calendar', build('https://calendar.google.com/calendar/render', {
        action: 'TEMPLATE', text: data.title, dates: allDay ? bare(data.date) + '/' + bare(dayAfter(lastDay)) : compact(start) + '/' + compact(end),
        ctz: 'America/New_York', location: data.location, details: data.description
      })],
      ['Outlook.com', build('https://outlook.live.com/calendar/0/deeplink/compose', outlook)],
      ['Microsoft 365', build('https://outlook.office.com/calendar/0/deeplink/compose', outlook)],
      ['Yahoo Calendar', build('https://calendar.yahoo.com/', {
        v: '60', title: data.title,
        st: allDay ? bare(data.date) : compact(start), et: allDay ? bare(lastDay) : compact(end),
        ...(allDay ? { dur: 'allday' } : {}),
        in_loc: data.location, desc: data.description
      })]
    ];
  }

  function initCalendarButtons() {
    let menu = null;
    let opener = null;

    function closeMenu(restoreFocus) {
      if (!menu) return;
      menu.remove();
      menu = null;
      opener.setAttribute('aria-expanded', 'false');
      if (restoreFocus) opener.focus();
    }

    function openMenu(btn) {
      const data = { ...btn.dataset };
      if (!data.date || !data.title) return;
      opener = btn;
      menu = el('div', { className: 'cal-menu', role: 'group', 'aria-label': 'Add to calendar' });
      calendarLinks(data).forEach(([label, href]) => {
        menu.appendChild(el('a', { href, target: '_blank', rel: 'noopener', className: 'cal-menu-item' }, label));
      });
      const ics = el('button', { type: 'button', className: 'cal-menu-item' }, 'Apple / Other (.ics file)');
      ics.addEventListener('click', () => downloadIcs(data));
      menu.appendChild(ics);
      document.body.appendChild(menu);

      const r = btn.getBoundingClientRect();
      const left = Math.max(12, Math.min(r.left, document.documentElement.clientWidth - menu.offsetWidth - 12));
      const below = r.bottom + 6;
      const fits = below + menu.offsetHeight <= window.innerHeight || r.top < menu.offsetHeight + 6;
      menu.style.left = left + window.scrollX + 'px';
      menu.style.top = (fits ? below : r.top - menu.offsetHeight - 6) + window.scrollY + 'px';
      btn.setAttribute('aria-expanded', 'true');
      menu.firstElementChild.focus({ preventScroll: true });
    }

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.js-add-to-cal');
      const toggleOff = btn && menu && btn === opener;
      const picked = menu && menu.contains(e.target) && e.target.closest('.cal-menu-item');
      closeMenu(Boolean(picked));
      if (btn && !toggleOff) openMenu(btn);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenu(true);
    });
    document.addEventListener('focusin', (e) => {
      if (menu && !menu.contains(e.target) && e.target !== opener) closeMenu(false);
    });
    window.addEventListener('resize', () => closeMenu(false));
  }

  // ── Built-In RSVP Modal ──
  function initRsvpModal() {
    const overlay = document.getElementById('rsvp-modal');
    const form = document.getElementById('rsvp-form');
    if (!overlay || !form) return;

    const titleEl = document.getElementById('rsvp-modal-title');
    const metaEl = document.getElementById('rsvp-modal-meta');
    const eventIdInput = document.getElementById('rsvp-event-id');
    const feedback = document.getElementById('rsvp-feedback');
    const submitBtn = document.getElementById('rsvp-submit-btn');

    function close() {
      window.SiteDialogs.close(overlay);
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('.site-modal-close') || e.target.closest('.site-modal-cancel')) {
        close();
      }
    });

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.js-open-rsvp');
      if (!btn) return;
      eventIdInput.value = btn.dataset.eventId || '';
      titleEl.textContent = btn.dataset.title || 'RSVP for Chapter Event';
      metaEl.textContent = btn.dataset.meta || '';
      feedback.textContent = '';
      feedback.className = 'subscribe-feedback';
      form.hidden = false;
      const prevSuccess = overlay.querySelector('.subscribe-success');
      if (prevSuccess) prevSuccess.remove();
      const nameInput = document.getElementById('rsvp-name');
      window.SiteDialogs.open(overlay, { trigger: btn, initialFocus: nameInput });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const turnstileField = form.querySelector('[name="cf-turnstile-response"]');
      const turnstileToken = turnstileField ? turnstileField.value : '';

      if (!name || !email) {
        feedback.textContent = 'Please enter your name and email address.';
        feedback.className = 'subscribe-feedback subscribe-feedback--error';
        return;
      }

      submitBtn.disabled = true;
      feedback.textContent = 'Submitting RSVP...';
      feedback.className = 'subscribe-feedback';

      try {
        const res = await fetch(API + '/rsvps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: eventIdInput.value,
            name,
            email,
            isMember: form.isMember.checked,
            isc2Id: form.isc2Id.value.trim() || null,
            notes: form.notes.value.trim() || null,
            turnstileToken
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          form.hidden = true;
          const panel = el('div', { className: 'subscribe-success', role: 'status' },
            svgNode('<svg class="subscribe-success-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/></svg>'),
            el('p', { className: 'subscribe-success-message' }, data.message || 'RSVP confirmed!'),
            el('button', { type: 'button', className: 'btn btn--sm site-modal-cancel' }, 'Done')
          );
          form.parentElement.appendChild(panel);
          window.SiteDialogs.focusSuccess(panel);
          form.reset();
        } else {
          feedback.textContent = data.error || 'Could not save RSVP. Please try again.';
          feedback.className = 'subscribe-feedback subscribe-feedback--error';
          const widget = form.querySelector('.cf-turnstile');
          if (widget && window.turnstile) {
            try { window.turnstile.reset(widget); } catch { /* noop */ }
          }
        }
      } catch {
        feedback.textContent = 'Network error. Please try again.';
        feedback.className = 'subscribe-feedback subscribe-feedback--error';
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  // ── Native Turnstile Forms (CFP & Mentorship) ──
  function initNativeForms() {
    document.querySelectorAll('form.native-form[data-endpoint]').forEach((form) => {
      const endpoint = form.dataset.endpoint;
      const feedback = form.querySelector('.subscribe-feedback');
      const submitBtn = form.querySelector('button[type="submit"]');

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!form.checkValidity()) {
          form.reportValidity();
          return;
        }
        const payload = {};
        new FormData(form).forEach((val, key) => {
          if (key === 'cf-turnstile-response') payload.turnstileToken = val;
          else payload[key] = typeof val === 'string' ? val.trim() : val;
        });

        submitBtn.disabled = true;
        if (feedback) {
          feedback.textContent = 'Submitting...';
          feedback.className = 'subscribe-feedback';
        }

        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok) {
            const panel = el('div', { className: 'subscribe-success', role: 'status' },
              svgNode('<svg class="subscribe-success-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/></svg>'),
              el('p', { className: 'subscribe-success-message' }, data.message || 'Submitted successfully!')
            );
            form.replaceChildren(panel);
            window.SiteDialogs.focusSuccess(panel);
          } else {
            if (feedback) {
              feedback.textContent = data.error || 'Something went wrong. Please try again.';
              feedback.className = 'subscribe-feedback subscribe-feedback--error';
            }
            const widget = form.querySelector('.cf-turnstile');
            if (widget && window.turnstile) {
              try { window.turnstile.reset(widget); } catch { /* noop */ }
            }
          }
        } catch {
          if (feedback) {
            feedback.textContent = 'Network error. Please try again.';
            feedback.className = 'subscribe-feedback subscribe-feedback--error';
          }
        } finally {
          submitBtn.disabled = false;
        }
      });
    });
  }

  // ── Dynamic Top Announcement Bar ──
  async function loadAnnouncementBar() {
    const bar = document.getElementById('announcement-bar-dynamic');
    if (!bar) return;

    let updates = null;
    let events = null;
    try { updates = await getUpdates(); } catch { /* ignore */ }
    try { events = await getEvents(); } catch { /* ignore */ }
    if (!updates && !events) return;

    const critical = (updates || []).find((u) => u.level === 'critical');
    const nextEvent = (events || [])
      .filter((e) => isFuture(e.date) && !e.is_external && !e.isExternal)
      .sort((a, b) => a.date.localeCompare(b.date))[0];

    const container = bar.querySelector('.container');
    if (!container) return;

    if (critical) {
      bar.hidden = false;
      bar.classList.add('announcement-bar--critical');
      container.replaceChildren();
      const pill = el('span', { className: 'announcement-pill' }, 'Alert');
      const strong = el('strong', null, critical.title);
      const detail = critical.body ? el('span', { className: 'announcement-detail' }, ' ' + critical.body) : null;
      if (critical.link_url) {
        const isExt = critical.link_url.startsWith('http');
        const link = el('a', {
          href: critical.link_url,
          target: isExt ? '_blank' : null,
          rel: isExt ? 'noopener' : null
        }, pill, strong, detail, el('span', { className: 'announcement-arrow' }, '→'));
        container.appendChild(link);
      } else {
        container.appendChild(el('span', { className: 'announcement-static' }, pill, strong, detail));
      }
      return;
    }

    if (nextEvent && window.location.pathname !== '/') {
      bar.hidden = false;
      bar.classList.remove('announcement-bar--critical');
      container.replaceChildren();
      const icon = svgNode('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><line x1="16" y1="3" x2="16" y2="7"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="3" y1="11" x2="21" y2="11"/></svg>');
      container.appendChild(
        el('a', { href: '/events/' },
          icon,
          el('strong', null, 'Next Up: ' + nextEvent.title),
          el('span', { className: 'announcement-detail' }, '· ' + dateFormatLong(nextEvent.date) + ' · ' + formatEventTime(nextEvent)),
          el('span', { className: 'announcement-arrow' }, '→')
        )
      );
      return;
    }

    bar.hidden = true;
  }

  // ── Shared Event UI Builders ──
  function buildSpeakerMiniCard(pres) {
    const avatar = pres.image
      ? el('img', { className: 'speaker-avatar', src: pres.image, alt: pres.speaker || pres.title })
      : el('div', { className: 'speaker-avatar speaker-avatar--initials', 'aria-hidden': 'true' }, initials(pres.speaker || pres.title));

    const nameEl = pres.speaker
      ? el('div', { className: 'speaker-name' },
          pres.linkedin
            ? el('a', { href: pres.linkedin, target: '_blank', rel: 'noopener' }, pres.speaker)
            : pres.speaker
        )
      : null;

    return el('div', { className: 'speaker-mini-card' },
      avatar,
      el('div', { className: 'speaker-info' },
        nameEl,
        el('div', { className: 'speaker-talk' }, pres.title),
        pres.description ? el('p', { className: 'speaker-abstract' }, pres.description) : null
      )
    );
  }

  // Logos usually contain the company name, so text is opt-in per sponsor (always shown without a logo)
  function showSponsorName(sp) {
    return Boolean(sp.show_name) || !sp.logo;
  }

  function buildSponsorCard(sp) {
    let logoNode = null;
    if (sp.logo) {
      const img = el('img', { src: sp.logo, alt: sp.name, className: 'event-sponsor-logo' });
      logoNode = sp.url
        ? el('a', { href: sp.url, target: '_blank', rel: 'noopener', className: 'event-sponsor-logo-link' }, img)
        : img;
    }
    const nameNode = showSponsorName(sp)
      ? el('div', { className: 'event-sponsor-name' },
          sp.url
            ? el('a', { href: sp.url, target: '_blank', rel: 'noopener' }, sp.name + ' ↗')
            : sp.name
        )
      : null;

    return el('div', { className: 'event-sponsor-card' },
      logoNode,
      nameNode || sp.summary
        ? el('div', { className: 'event-sponsor-info' },
            nameNode,
            sp.summary ? el('p', { className: 'event-sponsor-summary' }, sp.summary) : null
          )
        : null
    );
  }

  function buildCalButton(ev, className, label) {
    const btn = el('button', {
      type: 'button',
      className: className + ' js-add-to-cal',
      'data-title': ev.title,
      'data-date': ev.date,
      'data-end-date': ev.end_date || ev.endDate || '',
      'data-start-time': ev.start_time || ev.startTime || '',
      'data-end-time': ev.end_time || ev.endTime || '',
      'data-location': ev.location || '',
      'data-description': ev.description || ''
    });
    if (className.includes('btn-cal')) {
      btn.appendChild(svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="14" x2="12" y2="18"/><line x1="10" y1="16" x2="14" y2="16"/></svg>'));
    }
    btn.appendChild(document.createTextNode(label));
    return btn;
  }

  // ── Homepage Community Magazine Feature Hero + Secondary Events Bar ──
  async function loadHomeUpcoming() {
    const container = document.getElementById('home-events-dynamic');
    if (!container) return;
    const moreSection = document.getElementById('home-more-events-section');
    const moreContainer = document.getElementById('home-more-events-dynamic');

    try {
      const events = await getEvents();
      const allUpcoming = events
        .filter((e) => isFuture(e.date))
        .sort((a, b) => a.date.localeCompare(b.date));
      const officialUpcoming = allUpcoming.filter((e) => !e.is_external && !e.isExternal);
      // Community events stay on the Community Calendar unless opted in to the home page
      const externalUpcoming = allUpcoming.filter((e) => (e.is_external || e.isExternal) && (e.show_on_home || e.showOnHome));
      const secondary = [...officialUpcoming.slice(1), ...externalUpcoming].sort((a, b) => a.date.localeCompare(b.date));

      container.replaceChildren();

      if (!officialUpcoming.length) {
        container.appendChild(
          el('div', { className: 'mag-feature-grid' },
            el('div', { className: 'mag-poster-col' },
              el('div', { className: 'mag-poster-frame mag-poster-frame--editorial' },
                el('img', { src: '/images/meeting2.jpeg', alt: 'ISC2 Tampa Bay chapter meeting', className: 'mag-poster-bg', 'aria-hidden': 'true' }),
                el('div', { className: 'mag-poster-scrim', 'aria-hidden': 'true' }),
                el('div', { className: 'mag-poster-overlay' },
                  el('div', { className: 'mag-poster-pills' },
                    el('span', { className: 'mag-pill mag-pill--green' }, 'Quarterly Meetings'),
                    el('span', { className: 'mag-pill mag-pill--glass' }, 'Est. 2011')
                  ),
                  el('div', { className: 'mag-poster-caption' },
                    el('div', { className: 'mag-poster-kicker' }, 'WEST-CENTRAL FLORIDA'),
                    el('div', { className: 'mag-poster-headline' }, "Connecting Tampa Bay's InfoSec Community")
                  )
                )
              )
            ),
            el('div', { className: 'mag-content-col' },
              el('div', { className: 'mag-kicker' },
                el('span', { className: 'mag-live-dot', 'aria-hidden': 'true' }),
                'ISC2 Tampa Bay Chapter · 501(c)(3) Nonprofit'
              ),
              el('h1', { className: 'mag-title' }, "Tampa Bay's Home for Information Security Practitioners."),
              el('p', { className: 'mag-lead' }, 'We meet quarterly in the Tampa Bay area for practitioner talks, Group A CPE credits, networking, and our annual BSides Tampa conference. Our next meeting date will be posted soon.'),
              el('div', { className: 'mag-actions' },
                el('a', { href: '/membership/', className: 'btn btn--pill' }, 'Become a Member'),
                el('a', { href: '/resources/', className: 'btn-outline-pill' }, 'Browse Past Talks'),
                el('a', { href: '/events/', className: 'mag-text-cta' }, 'Past Events →')
              )
            )
          )
        );
      } else {
        const featured = officialUpcoming[0];
        const cpeCredits = featured.cpe_credits || featured.cpeCredits;
        const parkingInfo = featured.parking_info || featured.parkingInfo;
        const registration = window.SiteEventPolicy.registration(featured);
        const rsvpEnabled = registration.kind === 'rsvp';
        const detailsUrl = window.SiteEventPolicy.safeUrl(featured.url);
        const startTime = featured.start_time || featured.startTime || '10:00 AM';

        const pills = el('div', { className: 'mag-poster-pills' },
          el('span', { className: 'mag-pill mag-pill--green' }, `Next Meeting · ${dateMonth(featured.date)} ${dateDay(featured.date)}`),
          cpeCredits ? el('span', { className: 'mag-pill mag-pill--glass' }, cpeCredits) : null
        );

        const countdownAttrs = {
          className: featured.image ? 'mag-countdown-strip js-event-countdown' : 'mag-countdown-inline js-event-countdown',
          'data-date': featured.date,
          'data-start-time': startTime
        };
        const countdownNode = el('div', countdownAttrs,
          el('span', { className: 'mag-countdown-dot', 'aria-hidden': 'true' }),
          el('span', { className: 'mag-countdown-label' }, 'T-MINUS'),
          el('span', { className: 'mag-countdown-value' }, 'LOADING...')
        );

        const chapterCard = el('div', { className: 'mag-chapter-card', 'aria-label': 'Chapter at a glance' },
          el('div', { className: 'mag-chapter-stats' },
            el('div', { className: 'mag-stat' }, el('strong', null, '300+'), el('span', null, 'Active Members')),
            el('div', { className: 'mag-stat' }, el('strong', null, 'Est. 2011'), el('span', null, '1st ISC2 Chapter')),
            el('div', { className: 'mag-stat' }, el('strong', null, '$20 / yr'), el('span', null, 'Annual Dues'))
          ),
          el('p', { className: 'mag-chapter-note' }, 'First-timers and member guests are welcome to try a meeting before joining.'),
          el('div', { className: 'mag-chapter-links' },
            el('a', { href: '/membership/', className: 'text-link' }, 'Join for $20/yr →'),
            el('a', { href: '/resources/', className: 'text-link' }, 'Past Talks & Slides →')
          )
        );

        const posterCol = el('div', { className: 'mag-poster-col' },
          featured.image
            ? el('div', { className: 'mag-poster-frame mag-poster-frame--flyer' },
                pills,
                el('button', {
                  type: 'button',
                  className: 'mag-flyer-trigger js-open-lightbox',
                  'data-src': featured.image,
                  'data-alt': featured.title + ' flyer',
                  title: 'Click to enlarge flyer'
                },
                  el('img', { src: featured.image, alt: featured.title + ' flyer', className: 'mag-flyer-img' }),
                  el('span', { className: 'mag-flyer-zoom' }, 'Enlarge Flyer ↗')
                ),
                countdownNode
              )
            : el('div', { className: 'mag-poster-frame mag-poster-frame--editorial' },
                el('img', { src: '/images/meeting2.jpeg', alt: 'ISC2 Tampa Bay chapter meeting', className: 'mag-poster-bg', 'aria-hidden': 'true' }),
                el('div', { className: 'mag-poster-scrim', 'aria-hidden': 'true' }),
                el('div', { className: 'mag-poster-overlay' },
                  pills,
                  el('div', { className: 'mag-poster-caption' },
                    el('div', { className: 'mag-poster-kicker' }, 'UPCOMING CHAPTER MEETING · IN PERSON'),
                    el('div', { className: 'mag-poster-headline' }, featured.title),
                    countdownNode
                  )
                )
              ),
          chapterCard
        );

        const contentCol = el('div', { className: 'mag-content-col' },
          el('div', { className: 'mag-kicker' },
            el('span', { className: 'mag-live-dot', 'aria-hidden': 'true' }),
            featured.members_only || featured.membersOnly
              ? 'Next Chapter Meeting · Members Only'
              : 'Next Chapter Meeting · First-Timers & Guests Welcome'
          ),
          el('h1', { className: 'mag-title' }, featured.title),
          el('div', { className: 'mag-meta-row' },
            el('span', { className: 'mag-meta-chip' },
              svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>'),
              dateFormatLong(featured.date) + ' · ' + formatEventTime(featured)
            ),
            el('a', {
              href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(featured.location || ''),
              target: '_blank',
              rel: 'noopener',
              className: 'mag-meta-chip mag-meta-chip--link',
              title: 'Open venue in Google Maps'
            },
              svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>'),
              featured.location + ' ↗'
            )
          ),
          featured.description
            ? el('p', { className: 'mag-lead' },
                excerpt(featured.description),
                excerpt(featured.description) !== String(featured.description).replace(/\s+/g, ' ').trim()
                  ? el('a', { href: '/events/', className: 'mag-lead-more' }, ' More details →')
                  : null
              )
            : null,
          parkingInfo
            ? el('p', { className: 'mag-logistics-note' },
                svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'),
                el('span', null, parkingInfo)
              )
            : null
        );

        if (featured.presentations && featured.presentations.length) {
          const spGrid = el('div', { className: 'mag-speakers-grid' });
          featured.presentations.forEach((pres) => {
            const av = pres.image
              ? el('img', { className: 'mag-speaker-avatar', src: pres.image, alt: pres.speaker || pres.title })
              : el('div', { className: 'mag-speaker-avatar mag-speaker-avatar--initials', 'aria-hidden': 'true' }, initials(pres.speaker || pres.title));
            spGrid.appendChild(
              el('div', { className: 'mag-speaker-item' },
                av,
                el('div', { className: 'mag-speaker-info' },
                  pres.speaker
                    ? el('div', { className: 'mag-speaker-name' },
                        pres.linkedin ? el('a', { href: pres.linkedin, target: '_blank', rel: 'noopener' }, pres.speaker) : pres.speaker
                      )
                    : null,
                  pres.speaker_role ? el('div', { className: 'speaker-role' }, pres.speaker_role) : null,
                  el('div', { className: 'mag-speaker-talk' }, pres.title)
                )
              )
            );
          });
          contentCol.appendChild(
            el('div', { className: 'mag-speakers-block' },
              el('div', { className: 'mag-sublabel' }, 'Featured Speakers'),
              spGrid
            )
          );
        }

        const calBtn = buildCalButton(featured, 'btn-outline-pill', 'Add to Calendar');
        calBtn.prepend(svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'));

        if (registration.note) contentCol.appendChild(el('p', { className: 'mag-logistics-note' }, registration.note));
        contentCol.appendChild(
          el('div', { className: 'mag-actions' },
            rsvpEnabled
              ? el('button', {
                  type: 'button',
                  className: 'btn btn--pill js-open-rsvp',
                  'data-event-id': featured.id || '',
                  'data-title': featured.title,
                  'data-meta': dateFormatLong(featured.date) + ' · ' + formatEventTime(featured) + ' · ' + featured.location
                }, 'RSVP Now')
              : registration.kind === 'external'
                ? el('a', { href: registration.url, target: '_blank', rel: 'noopener', className: 'btn btn--pill' }, registration.label + ' ↗')
                : null,
            el('p', { className: 'mag-join-line' },
              featured.members_only || featured.membersOnly ? 'Members only. Not a member yet? ' : 'Not a member yet? ',
              el('a', { href: '/membership/' }, 'Join for $20/yr →')
            ),
            detailsUrl && (registration.kind !== 'external' || detailsUrl !== registration.url)
              ? el('a', { href: detailsUrl, target: '_blank', rel: 'noopener', className: 'btn-outline-pill' }, 'Event Details ↗') : null,
            calBtn,
            el('a', { href: '/events/', className: 'mag-text-cta' }, 'All Events →')
          )
        );

        if (featured.sponsors && featured.sponsors.length) {
          const spItems = el('div', { className: 'mag-sponsors-items' });
          featured.sponsors.forEach((sp) => {
            const logo = sp.logo ? el('img', { src: sp.logo, alt: sp.name, className: 'mag-sponsor-logo' }) : null;
            spItems.appendChild(
              el('div', { className: 'mag-sponsor-chip' },
                logo && sp.url
                  ? el('a', { href: sp.url, target: '_blank', rel: 'noopener', className: 'mag-sponsor-logo-link' }, logo)
                  : logo,
                !showSponsorName(sp)
                  ? null
                  : sp.url
                    ? el('a', { href: sp.url, target: '_blank', rel: 'noopener' }, sp.name + ' ↗')
                    : el('span', null, sp.name)
              )
            );
          });
          contentCol.appendChild(
            el('div', { className: 'mag-sponsors-bar' },
              el('span', { className: 'mag-sponsors-label' }, 'Supported by'),
              spItems
            )
          );
        }

        container.appendChild(el('article', { className: 'mag-feature-grid' }, posterCol, contentCol));
      }

      if (window.__refreshCountdowns) window.__refreshCountdowns();

      if (moreSection && moreContainer) {
        if (secondary.length > 1) {
          moreSection.hidden = false;
          const items = el('div', { className: 'more-events-items' });
          secondary.slice(1, 4).forEach((ev) => {
            const isExt = Boolean(ev.is_external || ev.isExternal);
            const hostOrg = ev.host_org || ev.hostOrg;
            items.appendChild(
              el('div', { className: isExt ? 'more-event-pill more-event-pill--community' : 'more-event-pill' },
                el('span', { className: 'more-event-date' }, dateMonth(ev.date) + ' ' + dateDay(ev.date)),
                isExt ? el('span', { className: 'more-event-host' }, hostOrg || 'Community') : null,
                el('span', { className: 'more-event-title' }, ev.title),
                isExt ? buildCostPill(ev) : null,
                ev.url ? el('a', { href: ev.url, target: '_blank', rel: 'noopener', className: 'text-link' }, 'Details ↗') : null
              )
            );
          });
          moreContainer.replaceChildren(
            el('span', { className: 'more-events-label' }, 'More on the Radar'),
            items,
            externalUpcoming.length
              ? el('p', { className: 'more-events-note' }, 'External listings are for awareness only and are not necessarily endorsements. Hosts may or may not be affiliated with our chapter.')
              : ''
          );
        } else {
          moreSection.hidden = true;
        }
      }
    } catch { /* keep static fallback */ }
  }

  // ── Homepage Borderless 3-Col Newsroom (Updates + Secondary Community Events) ──
  async function loadHomeUpdates() {
    const section = document.getElementById('home-updates-section');
    const container = document.getElementById('home-updates-dynamic');
    if (!section || !container) return;

    try {
      let anySuccess = false;
      const [updates, events] = await Promise.all([
        getUpdates().then((d) => { anySuccess = true; return d; }).catch(() => []),
        getEvents().then((d) => { anySuccess = true; return d; }).catch(() => [])
      ]);
      if (!anySuccess) return;
      const general = (updates || []).filter((u) => u.level !== 'critical');
      const allUpcoming = (events || []).filter((e) => isFuture(e.date)).sort((a, b) => a.date.localeCompare(b.date));
      const officialUpcoming = allUpcoming.filter((e) => !e.is_external && !e.isExternal);
      // Community events stay on the Community Calendar unless opted in to the home page
      const externalUpcoming = allUpcoming.filter((e) => (e.is_external || e.isExternal) && (e.show_on_home || e.showOnHome));
      const secondary = [...officialUpcoming.slice(1), ...externalUpcoming].sort((a, b) => a.date.localeCompare(b.date));

      if (!general.length && !secondary.length) {
        section.hidden = true;
        return;
      }

      section.hidden = false;
      const grid = el('div', { className: 'newsroom-grid' });
      const maxUpdates = secondary.length ? 2 : 3;

      for (const u of general.slice(0, maxUpdates)) {
        const isExtUrl = u.link_url && u.link_url.startsWith('http');
        const titleInner = u.link_url
          ? el('a', { href: u.link_url, target: isExtUrl ? '_blank' : null, rel: isExtUrl ? 'noopener' : null }, u.title)
          : u.title;
        const linkEl = u.link_url
          ? el('a', {
              href: u.link_url,
              target: isExtUrl ? '_blank' : null,
              rel: isExtUrl ? 'noopener' : null,
              className: 'text-link newsroom-link'
            }, (u.link_text || 'Read more') + ' →')
          : null;

        grid.appendChild(
          el('article', { className: u.pinned ? 'newsroom-item newsroom-item--green' : 'newsroom-item newsroom-item--slate' },
            el('div', { className: 'newsroom-meta' },
              el('span', null, dateFormatLong(u.date)),
              el('span', null, '·'),
              el('span', null, u.pinned ? 'Pinned Update' : 'Chapter News')
            ),
            el('h3', { className: 'newsroom-title' }, titleInner),
            u.body ? el('p', { className: 'newsroom-body' }, excerpt(u.body)) : null,
            linkEl
          )
        );
      }

      const slotsLeft = 3 - grid.children.length;
      for (const ev of secondary.slice(0, Math.max(0, slotsLeft))) {
        const isExt = Boolean(ev.is_external || ev.isExternal);
        const hostOrg = ev.host_org || ev.hostOrg;
        grid.appendChild(
          el('article', { className: isExt ? 'newsroom-item newsroom-item--amber' : 'newsroom-item newsroom-item--green' },
            el('div', { className: 'newsroom-meta' },
              el('span', null, `${dateMonth(ev.date)} ${dateDay(ev.date)}`),
              el('span', null, '·'),
              el('span', null, isExt ? (hostOrg || 'Sister Group') : 'Also Coming Up'),
              isExt ? buildCostPill(ev) : null
            ),
            el('h3', { className: 'newsroom-title' },
              ev.url
                ? el('a', { href: ev.url, target: '_blank', rel: 'noopener' }, ev.title + ' ↗')
                : el('a', { href: '/events/' }, ev.title)
            ),
            el('p', { className: 'newsroom-body' }, ev.description ? excerpt(ev.description) : `${formatEventTime(ev)} at ${ev.location}`),
            el('a', {
              href: ev.url || '/events/',
              target: ev.url ? '_blank' : null,
              rel: ev.url ? 'noopener' : null,
              className: 'text-link newsroom-link'
            }, isExt ? 'Event Details ↗' : 'View on Calendar →')
          )
        );
      }

      container.replaceChildren(
        el('div', { className: 'newsroom-header' },
          el('div', null,
            el('span', { className: 'section-label' }, 'Latest News & Community'),
            el('h2', null, 'Chapter Dispatch')
          ),
          el('div', { className: 'newsroom-header-links' },
            el('a', { href: '/updates/', className: 'text-link' }, 'All Updates →'),
            el('a', { href: '/events/', className: 'text-link' }, 'Full Calendar →')
          )
        ),
        grid
      );
    } catch { /* keep static fallback */ }
  }

  // ── Full News & Updates Page (/updates/) ──
  async function loadUpdatesPage() {
    const container = document.getElementById('updates-page-dynamic');
    if (!container) return;
    const linkedinUrl = container.dataset.linkedin || 'https://www.linkedin.com/company/isc2-tampa-bay-chapter/';

    try {
      const updates = await getUpdates();
      container.replaceChildren();

      if (!updates || !updates.length) {
        container.appendChild(
          el('div', { className: 'spotlight-empty' },
            el('h3', null, 'No Chapter Updates Right Now'),
            el('p', null,
              'Follow us on ',
              el('a', { href: linkedinUrl, target: '_blank', rel: 'noopener' }, 'LinkedIn'),
              ' or subscribe to ',
              el('a', { href: '/#stay-connected' }, 'email announcements'),
              ' to hear about upcoming meetings and chapter news.'
            ),
            el('a', { href: '/events/', className: 'text-link' }, 'See Upcoming Events →')
          )
        );
        return;
      }

      const feed = el('div', { className: 'updates-feed' });
      for (const u of updates) {
        const isCrit = u.level === 'critical';
        const cardClass = isCrit
          ? 'update-feed-card update-feed-card--critical'
          : u.pinned
            ? 'update-feed-card update-feed-card--pinned'
            : 'update-feed-card';

        const badges = el('div', { className: 'update-badges' },
          isCrit ? el('span', { className: 'update-critical-badge' }, 'Critical Announcement') : null,
          u.pinned ? el('span', { className: 'update-pin-badge' }, 'Pinned') : null
        );

        const linkEl = u.link_url
          ? el('a', {
              href: u.link_url,
              target: u.link_url.startsWith('http') ? '_blank' : null,
              rel: u.link_url.startsWith('http') ? 'noopener' : null,
              className: 'text-link update-link'
            }, (u.link_text || 'Read more') + ' →')
          : null;

        feed.appendChild(
          el('article', { className: cardClass },
            el('div', { className: 'update-card-top' },
              el('span', { className: 'update-date' }, dateFormatLong(u.date)),
              badges
            ),
            el('h2', { className: 'update-feed-title' }, u.title),
            u.body ? el('p', { className: 'update-feed-body' }, u.body) : null,
            linkEl
          )
        );
      }
      container.appendChild(feed);
    } catch { /* keep static fallback */ }
  }

  // ── Events Page ──
  function buildDateBadge(dateStr) {
    return el('div', { className: 'event-date-badge' },
      el('span', { className: 'event-date-month' }, dateMonth(dateStr)),
      el('span', { className: 'event-date-day' }, String(dateDay(dateStr))),
      el('span', { className: 'event-date-dow' }, dateDow(dateStr))
    );
  }

  function buildEventCard(ev, isUpcoming) {
    const classes = ['event-card', 'event-card--' + (ev.type || 'chapter')];
    if (isUpcoming) classes.push('animate-on-scroll');
    else classes.push('event-card--past');

    const dateGroup = el('div', { className: 'event-date-group' }, buildDateBadge(ev.date));
    const endDate = ev.end_date || ev.endDate;
    if (endDate) {
      dateGroup.appendChild(el('span', { className: 'event-date-sep' }, '-'));
      dateGroup.appendChild(buildDateBadge(endDate));
    }

    let logoEl;
    if (ev.image) {
      logoEl = el('button', {
        type: 'button',
        className: 'event-logo-btn js-open-lightbox',
        'data-src': ev.image,
        'data-alt': ev.title + ' flyer',
        title: 'View flyer'
      }, el('img', { className: 'event-logo-img', src: ev.image, alt: ev.title }));
    } else {
      logoEl = el('div', { className: 'event-logo event-logo--' + (ev.type || 'chapter') },
        el('span', null, ev.type === 'community' ? 'BSides Tampa' : 'ISC2 Chapter')
      );
    }

    const cpeCredits = ev.cpe_credits || ev.cpeCredits;
    const parkingInfo = ev.parking_info || ev.parkingInfo;
    const registration = window.SiteEventPolicy.registration(ev);
    const rsvpEnabled = registration.kind === 'rsvp';
    const detailsUrl = window.SiteEventPolicy.safeUrl(ev.url);

    const meta = el('div', { className: 'event-meta' },
      ev.members_only || ev.membersOnly ? el('span', { className: 'event-meta-pill event-meta-members' }, 'Members only') : null,
      cpeCredits ? el('span', { className: 'event-meta-pill event-meta-cpe' }, cpeCredits) : null,
      el('span', { className: 'event-meta-pill' },
        svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>'),
        ' ' + formatEventTime(ev)
      ),
      el('a', {
        href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(ev.location || ''),
        target: '_blank',
        rel: 'noopener',
        className: 'event-meta-pill',
        title: 'Open in Google Maps'
      },
        svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>'),
        ' ' + ev.location
      ),
      isUpcoming && rsvpEnabled
        ? el('button', {
            type: 'button',
            className: 'event-meta-pill event-meta-link js-open-rsvp',
            'data-event-id': ev.id || '',
            'data-title': ev.title,
            'data-meta': dateFormatLong(ev.date) + ' · ' + formatEventTime(ev) + ' · ' + ev.location
          }, 'RSVP Now')
        : isUpcoming && registration.kind === 'external'
          ? el('a', { href: registration.url, target: '_blank', rel: 'noopener', className: 'event-meta-pill event-meta-link' }, registration.label + ' ↗')
          : null,
      detailsUrl && (!isUpcoming || registration.kind !== 'external' || detailsUrl !== registration.url)
        ? el('a', { href: detailsUrl, target: '_blank', rel: 'noopener', className: isUpcoming ? 'event-meta-pill event-meta-cal' : 'event-meta-pill event-meta-link' }, isUpcoming ? 'Details ↗' : 'Details →') : null,
      isUpcoming ? buildCalButton(ev, 'event-meta-pill event-meta-cal', '+ Calendar') : null
    );

    const top = el('div', { className: 'event-card-top' },
      dateGroup,
      logoEl,
      el('div', { className: 'event-details' },
        el('h3', { className: 'event-title' }, ev.title),
        ev.description ? el('p', { className: 'event-description' }, ev.description) : null,
        meta,
        isUpcoming && registration.note ? el('p', { className: 'event-parking-note' }, registration.note) : null,
        isUpcoming && parkingInfo ? el('p', { className: 'event-parking-note' }, parkingInfo) : null
      )
    );

    const card = el('div', { className: classes.join(' ') }, top);

    const hasPres = ev.presentations && ev.presentations.length > 0;
    const hasSponsors = ev.sponsors && ev.sponsors.length > 0;

    if (isUpcoming && (hasPres || hasSponsors)) {
      const extras = el('div', { className: 'event-card-extras' });
      if (hasPres) {
        const spList = el('div', { className: 'event-extra-speakers' });
        ev.presentations.forEach((pres) => {
          const av = pres.image
            ? el('img', { src: pres.image, alt: pres.speaker || pres.title, className: 'event-extra-avatar' })
            : el('span', { className: 'event-extra-avatar event-extra-avatar--initials' }, initials(pres.speaker || pres.title));
          spList.appendChild(
            el('div', { className: 'event-extra-speaker' },
              av,
              el('div', null,
                pres.speaker
                  ? el('div', { className: 'event-extra-speaker-name' },
                      pres.linkedin ? el('a', { href: pres.linkedin, target: '_blank', rel: 'noopener' }, pres.speaker) : pres.speaker
                    )
                  : null,
                pres.speaker_role ? el('div', { className: 'speaker-role' }, pres.speaker_role) : null,
                el('div', { className: 'event-extra-talk' }, pres.title)
              )
            )
          );
        });
        extras.appendChild(
          el('div', { className: 'event-extra-section' },
            el('span', { className: 'event-extra-label' }, 'Speakers & Talks'),
            spList
          )
        );
      }
      if (hasSponsors) {
        const spChips = el('div', { className: 'event-extra-sponsors' });
        ev.sponsors.forEach((sp) => {
          const children = [
            sp.logo ? el('img', { src: sp.logo, alt: sp.name }) : null,
            showSponsorName(sp) ? el('span', null, sp.name) : null
          ];
          spChips.appendChild(
            sp.url
              ? el('a', { href: sp.url, target: '_blank', rel: 'noopener', className: 'event-extra-sponsor-chip' }, ...children)
              : el('span', { className: 'event-extra-sponsor-chip' }, ...children)
          );
        });
        extras.appendChild(
          el('div', { className: 'event-extra-section' },
            el('span', { className: 'event-extra-label' }, 'Sponsors'),
            spChips
          )
        );
      }
      card.appendChild(extras);
    } else if (!isUpcoming && hasPres) {
      const rows = el('div', { className: 'event-past-resources' });
      ev.presentations.forEach((pres) => {
        rows.appendChild(
          el('div', { className: 'event-past-resource-row' },
            el('div', null,
              el('strong', null, pres.title),
              pres.speaker ? el('span', null, ' by ' + pres.speaker) : null
            ),
            el('div', { className: 'event-past-resource-links' },
              pres.slides ? el('a', { href: pres.slides, target: '_blank', rel: 'noopener', className: 'event-res-link' }, 'Slides ↗') : null,
              pres.video ? el('a', { href: pres.video, target: '_blank', rel: 'noopener', className: 'event-res-link' }, 'Recording ↗') : null
            )
          )
        );
      });
      card.appendChild(
        el('div', { className: 'event-card-extras' },
          el('div', { className: 'event-extra-section' },
            el('span', { className: 'event-extra-label' }, 'Session Slides & Resources'),
            rows
          )
        )
      );
    }

    return card;
  }

  function buildExternalEventCard(ev) {
    const dateGroup = el('div', { className: 'event-date-group' }, buildDateBadge(ev.date));
    const endDate = ev.end_date || ev.endDate;
    if (endDate) {
      dateGroup.appendChild(el('span', { className: 'event-date-sep' }, '-'));
      dateGroup.appendChild(buildDateBadge(endDate));
    }
    const hostOrg = ev.host_org || ev.hostOrg || 'Community Partner';
    const meta = el('div', { className: 'event-meta' },
      el('span', { className: 'event-meta-pill' },
        svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>'),
        ' ' + formatEventTime(ev)
      ),
      el('a', {
        href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(ev.location || ''),
        target: '_blank',
        rel: 'noopener',
        className: 'event-meta-pill',
        title: 'Open in Google Maps'
      },
        svgNode('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>'),
        ' ' + ev.location
      ),
      ev.url ? el('a', { href: ev.url, target: '_blank', rel: 'noopener', className: 'event-meta-pill' }, 'Event Page ↗') : null,
      buildCalButton(
        { ...ev, title: '[Community] ' + ev.title, description: `Hosted by ${hostOrg} (not an official ISC2 Tampa Bay event). ${ev.description || ''} Listed for awareness only; not necessarily an endorsement, and the host may or may not be affiliated with the ISC2 Tampa Bay Chapter.` },
        'event-meta-pill event-meta-cal event-meta-cal--dark',
        '+ Calendar'
      )
    );

    const registerUrl = ev.register_url || ev.registerUrl || ev.url;
    const logo = ev.image ? el('img', { className: 'external-event-logo', src: ev.image, alt: hostOrg + ' logo', loading: 'lazy' }) : null;

    return el('div', { className: 'event-card event-card--external' },
      el('div', { className: 'event-card-top' },
        dateGroup,
        logo && ev.url
          ? el('a', { href: ev.url, target: '_blank', rel: 'noopener', className: 'external-event-logo-link' }, logo)
          : logo,
        el('div', { className: 'event-details' },
          el('div', { className: 'external-event-badges' },
            buildCostPill(ev),
            el('span', { className: 'external-host-pill' }, 'Hosted by ' + hostOrg),
            el('span', { className: 'external-unofficial-pill' }, 'Community Event')
          ),
          el('h3', { className: 'event-title' },
            ev.url ? el('a', { href: ev.url, target: '_blank', rel: 'noopener' }, ev.title) : ev.title
          ),
          ev.description ? el('p', { className: 'event-description' }, ev.description) : null,
          meta,
          registerUrl
            ? el('a', { href: registerUrl, target: '_blank', rel: 'noopener', className: 'external-register-btn' }, 'Register with External Host ↗')
            : null
        )
      )
    );
  }

  async function loadEventsPage() {
    const container = document.getElementById('events-dynamic');
    if (!container) return;
    const linkedinUrl = container.dataset.linkedin || 'https://www.linkedin.com/company/isc2-tampa-bay-chapter/';

    try {
      const events = await getEvents();
      const chapterUpcoming = events
        .filter((e) => isFuture(e.date) && !e.is_external && !e.isExternal)
        .sort((a, b) => a.date.localeCompare(b.date));
      const past = events
        .filter((e) => !isFuture(e.date) && !e.is_external && !e.isExternal)
        .sort((a, b) => b.date.localeCompare(a.date));

      container.replaceChildren();

      if (chapterUpcoming.length) {
        container.appendChild(el('span', { className: 'section-label', style: 'display:block;text-align:center;' }, 'Coming Up'));
        container.appendChild(el('h2', { className: 'events-page-title' }, 'Upcoming Chapter Events'));
        const wrap = el('div', { className: 'upcoming-events' });
        chapterUpcoming.forEach((ev) => wrap.appendChild(buildEventCard(ev, true)));
        container.appendChild(wrap);
      }

      container.appendChild(
        el('div', { className: 'community-cal-callout' },
          el('div', null,
            el('span', { className: 'section-label' }, 'Sister Groups & Partners'),
            el('h3', null, 'Looking for other local security events?'),
            el('p', null, 'Meetups, conferences, and trainings hosted by other Tampa Bay groups are on our separate Community Calendar.')
          ),
          el('a', { href: '/events/community/', className: 'btn btn-outline' }, 'Community Calendar →')
        )
      );

      if (past.length) {
        container.appendChild(el('span', { className: 'section-label', style: 'display:block;text-align:center;margin-top:48px;' }, 'Archive'));
        container.appendChild(el('h3', { className: 'events-section-heading' }, 'Past Events'));
        past.forEach((ev) => container.appendChild(buildEventCard(ev, false)));
      }

      container.appendChild(
        el('p', { className: 'events-footer-note' },
          'Follow us on ',
          el('a', { href: linkedinUrl, target: '_blank', rel: 'noopener' }, 'LinkedIn'),
          ' for the latest announcements, or ',
          el('a', { href: '/api/calendar.ics' }, 'subscribe to our chapter calendar (.ics)'),
          '. Events from other groups are on the ',
          el('a', { href: '/events/community/' }, 'Community Calendar'),
          '.'
        )
      );
    } catch { /* keep static fallback */ }
  }

  // ── Community Calendar (events hosted by other groups) ──
  async function loadCommunityPage() {
    const container = document.getElementById('community-events-dynamic');
    if (!container) return;

    try {
      const events = await getEvents();
      const upcoming = events
        .filter((e) => isFuture(e.date) && (e.is_external || e.isExternal))
        .sort((a, b) => a.date.localeCompare(b.date));

      container.replaceChildren(
        el('p', { className: 'community-events-note' }, 'These events are hosted by other organizations, not the ISC2 Tampa Bay Chapter. They are listed for awareness only. A listing is not necessarily an endorsement, and hosts may or may not be affiliated with our chapter. Please confirm dates, cost, and registration details with the host.'),
        upcoming.length
          ? el('div', { className: 'community-events-block' }, ...upcoming.map(buildExternalEventCard))
          : el('p', { className: 'community-empty' }, 'No community events are listed right now. Check back soon.'),
        el('p', { className: 'events-footer-note' },
          'Looking for our own meetings? See the ',
          el('a', { href: '/events/' }, 'chapter events calendar'),
          '. You can also ',
          el('a', { href: '/api/calendar.ics?feed=community' }, 'subscribe to the community calendar (.ics)'),
          '.'
        )
      );
    } catch { /* keep static fallback */ }
  }

  // ── Resources Page + Search & Tag Filtering ──
  let activeTagFilter = '';
  let activeSearchQuery = '';

  function applyResourceFilters() {
    const container = document.getElementById('resources-dynamic');
    if (!container) return;

    const grids = container.querySelectorAll('.resource-grid');
    let totalVisible = 0;

    grids.forEach((grid) => {
      const heading = grid.previousElementSibling;
      let gridVisible = 0;
      grid.querySelectorAll('.resource-card').forEach((card) => {
        const searchStr = card.dataset.search || '';
        const cardTags = (card.dataset.tags || '').split('|').filter(Boolean);
        const matchesSearch = !activeSearchQuery || searchStr.includes(activeSearchQuery);
        const matchesTag = !activeTagFilter || cardTags.includes(activeTagFilter);
        const visible = matchesSearch && matchesTag;
        card.hidden = !visible;
        if (visible) {
          gridVisible++;
          totalVisible++;
        }
      });
      grid.hidden = gridVisible === 0;
      if (heading && heading.classList.contains('resource-year-heading')) {
        heading.hidden = gridVisible === 0;
      }
    });

    let emptyMsg = container.querySelector('.resources-empty-msg');
    if (totalVisible === 0) {
      if (!emptyMsg) {
        emptyMsg = el('p', { className: 'resources-empty-msg' }, 'No presentations match your search or topic filter.');
        container.appendChild(emptyMsg);
      }
    } else if (emptyMsg) {
      emptyMsg.remove();
    }
  }

  function initResourceFilters() {
    const searchInput = document.getElementById('resources-search');
    const tagBar = document.getElementById('resources-tag-filters');
    if (!searchInput && !tagBar) return;

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        activeSearchQuery = searchInput.value.trim().toLowerCase();
        applyResourceFilters();
      });
    }
    if (tagBar) {
      tagBar.addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-tag-btn');
        if (!btn) return;
        tagBar.querySelectorAll('.filter-tag-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        activeTagFilter = btn.dataset.tag || '';
        applyResourceFilters();
      });
    }
  }

  async function loadResourcesPage() {
    const container = document.getElementById('resources-dynamic');
    if (!container) return;

    try {
      const allPres = await fetchJson('/presentations');
      const presentations = allPres
        .filter(isPublishedResource)
        .sort((a, b) => b.date.localeCompare(a.date));

      const years = [...new Set(presentations.map((p) => p.date.split('-')[0]))].sort().reverse();
      const allTags = [...new Set(presentations.flatMap((p) => p.tags || []).filter(Boolean))].sort((a, b) => a.localeCompare(b));

      // Rebuild tag filter buttons
      const tagBar = document.getElementById('resources-tag-filters');
      if (tagBar) {
        tagBar.replaceChildren(
          el('button', { type: 'button', className: activeTagFilter === '' ? 'filter-tag-btn active' : 'filter-tag-btn', 'data-tag': '' }, 'All Topics'),
          ...allTags.map((t) =>
            el('button', {
              type: 'button',
              className: activeTagFilter === t.toLowerCase() ? 'filter-tag-btn active' : 'filter-tag-btn',
              'data-tag': t.toLowerCase()
            }, t)
          )
        );
      }

      container.replaceChildren();
      for (const year of years) {
        container.appendChild(el('h3', { className: 'resource-year-heading' }, year));
        const grid = el('div', { className: 'resource-grid' });
        const yearPres = presentations.filter((p) => p.date.startsWith(year));

        for (const pres of yearPres) {
          const tags = pres.tags || [];
          const searchBlob = [pres.title, pres.speaker, pres.event, pres.description, tags.join(' ')].filter(Boolean).join(' ').toLowerCase();
          const card = el('div', {
            className: 'resource-card animate-on-scroll',
            'data-search': searchBlob,
            'data-tags': tags.map((t) => t.toLowerCase()).join('|')
          });

          if (pres.image) {
            card.appendChild(el('div', { className: 'resource-card-photo' }, el('img', { src: pres.image, alt: pres.speaker || '' })));
          }

          const metaP = el('p', { className: 'resource-card-meta' });
          if (pres.speaker) {
            metaP.appendChild(
              el('span', { className: 'resource-speaker' },
                svgNode('<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>'),
                pres.linkedin ? el('a', { href: pres.linkedin, target: '_blank', rel: 'noopener' }, pres.speaker) : pres.speaker,
                pres.speaker_role ? el('span', { className: 'speaker-role speaker-role--inline' }, ', ' + pres.speaker_role) : null
              )
            );
          }
          metaP.appendChild(
            el('span', { className: 'resource-date' },
              svgNode('<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 3h-1V1h-2v2H8V1H6v2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11z"/></svg>'),
              dateFormatLong(pres.date)
            )
          );

          const body = el('div', { className: 'resource-card-body' },
            el('h4', { className: 'resource-card-title' }, pres.title),
            metaP,
            el('p', { className: 'resource-card-event' }, el('a', { href: '/events/' }, pres.event)),
            pres.description ? el('p', { className: 'resource-card-desc' }, pres.description) : null,
            tags.length
              ? el('div', { className: 'resource-tags' }, ...tags.map((t) => el('span', { className: 'resource-tag' }, t)))
              : null
          );
          card.appendChild(body);

          if (pres.slides || pres.video) {
            const actions = el('div', { className: 'resource-card-actions' });
            if (pres.slides) {
              actions.appendChild(
                el('a', { href: pres.slides, className: 'resource-action', target: '_blank', rel: 'noopener' },
                  svgNode('<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm-1 7V3.5L18.5 9H13zM6 20V4h5v7h7v9H6z"/></svg>'),
                  'Slides'
                )
              );
            }
            if (pres.video) {
              actions.appendChild(
                el('a', { href: pres.video, className: 'resource-action', target: '_blank', rel: 'noopener' },
                  svgNode('<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'),
                  'Recording'
                )
              );
            }
            card.appendChild(actions);
          }

          grid.appendChild(card);
        }
        container.appendChild(grid);
      }

      applyResourceFilters();
    } catch { /* keep static fallback */ }
  }

  // ── Annual Sponsors on /sponsorship/ ──
  async function loadAnnualSponsors() {
    const section = document.getElementById('annual-sponsors-section');
    const container = document.getElementById('annual-sponsors-dynamic');
    if (!section || !container) return;

    try {
      const sponsors = await fetchJson('/sponsors');
      const annual = (sponsors || []).filter((s) => s.is_annual);
      if (!annual.length) {
        section.hidden = true;
        return;
      }
      section.hidden = false;
      container.replaceChildren(...annual.map(buildSponsorCard));
    } catch { /* keep static fallback */ }
  }

  // ── Volunteer Openings & 1-Click Role Pre-Selection ──
  function roleCategoryLabel(cat) {
    if (cat === 'board') return 'Board Opening';
    if (cat === 'event') return 'Event Team';
    if (cat === 'committee') return 'Committee';
    return 'Chapter Role';
  }

  function initVolunteerApplyButtons() {
    const select = document.getElementById('volunteer-role-select');
    const hiddenName = document.getElementById('volunteer-role-name');
    if (!select) return;

    const syncHiddenName = () => {
      if (!hiddenName) return;
      const opt = select.options[select.selectedIndex];
      hiddenName.value = (opt && opt.dataset.roleName) || (opt && opt.textContent) || 'General Volunteer / Wherever Needed';
    };
    select.addEventListener('change', syncHiddenName);
    syncHiddenName();

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.js-apply-role');
      if (!btn) return;
      const roleId = btn.dataset.roleId || '';
      const roleName = btn.dataset.roleName || '';
      if (roleId) {
        select.value = roleId;
      }
      if (hiddenName && roleName) hiddenName.value = roleName;

      const applySection = document.getElementById('apply');
      if (applySection) {
        applySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      select.classList.add('field-highlight');
      setTimeout(() => select.classList.remove('field-highlight'), 1400);
      const nameInput = document.getElementById('vol-name');
      if (nameInput) setTimeout(() => nameInput.focus({ preventScroll: true }), 450);
    });
  }

  async function loadVolunteerPage() {
    const grid = document.getElementById('volunteer-roles-dynamic');
    const select = document.getElementById('volunteer-role-select');
    if (!grid && !select) return;

    try {
      const roles = await fetchJson('/volunteer-roles');
      if (!Array.isArray(roles)) return;

      if (grid) {
        grid.replaceChildren();
        if (!roles.length) {
          grid.appendChild(
            el('p', { className: 'resources-empty-msg', style: 'grid-column:1/-1;' },
              'No specific positions are listed right now, but we always welcome general volunteers! Use the form below to tell us how you would like to help.'
            )
          );
        } else {
          roles.forEach((role) => {
            const cat = role.category || 'general';
            const catClass = cat === 'general' ? 'volunteer-cat-pill' : `volunteer-cat-pill volunteer-cat-pill--${cat}`;
            grid.appendChild(
              el('div', { className: 'volunteer-card' },
                el('div', { className: 'volunteer-card-top' },
                  el('span', { className: catClass }, roleCategoryLabel(cat)),
                  role.commitment ? el('span', { className: 'volunteer-commitment' }, role.commitment) : null
                ),
                el('h3', null, role.name),
                role.description ? el('p', null, role.description) : null,
                el('div', { className: 'volunteer-card-footer' },
                  el('button', {
                    type: 'button',
                    className: 'volunteer-apply-btn js-apply-role',
                    'data-role-id': role.id,
                    'data-role-name': role.name
                  }, 'Apply for this Role →')
                )
              )
            );
          });
        }
      }

      if (select) {
        const prevVal = select.value;
        select.replaceChildren(
          el('option', { value: '', 'data-role-name': 'General Volunteer / Wherever Needed' }, 'General Volunteer / Wherever Needed'),
          ...roles.map((r) =>
            el('option', { value: r.id, 'data-role-name': r.name }, r.commitment ? `${r.name} (${r.commitment})` : r.name)
          )
        );
        if (prevVal) select.value = prevVal;
        select.dispatchEvent(new Event('change'));
      }
    } catch { /* keep static fallback */ }
  }

  function observeNewElements() {
    if (window.__scrollObserver) {
      document.querySelectorAll('.animate-on-scroll:not(.visible)').forEach((node) => {
        window.__scrollObserver.observe(node);
      });
    }
  }

  // Run on page load
  document.addEventListener('DOMContentLoaded', async () => {
    initLightbox();
    initCalendarButtons();
    initRsvpModal();
    initNativeForms();
    initResourceFilters();
    initVolunteerApplyButtons();

    await Promise.allSettled([
      loadAnnouncementBar(),
      loadHomeUpcoming(),
      loadHomeUpdates(),
      loadUpdatesPage(),
      loadEventsPage(),
      loadCommunityPage(),
      loadResourcesPage(),
      loadAnnualSponsors(),
      loadVolunteerPage()
    ]);
    observeNewElements();
  });
})();
