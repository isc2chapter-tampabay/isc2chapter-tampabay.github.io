// ISC2 Tampa Bay Chapter - Unified Admin Panel

const API = '/api';

// ── State ──
let events = [];
let eventFilter = 'all';
const selectedEventIds = new Set();
let presentations = [];
let sponsors = [];
let updates = [];
let mentorshipRequests = [];
let volunteerRoles = [];
let volunteerApplications = [];

// ── Init ──
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.admin-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.admin-nav-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.admin-section').forEach((s) => s.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`section-${btn.dataset.section}`).classList.add('active');
    });
  });

  loadAll();
});

async function loadAll() {
  await Promise.allSettled([
    loadEvents(),
    loadSponsors(),
    loadUpdates(),
    loadPresentations(),
    loadVolunteerRoles(),
    loadVolunteerApplications(),
    loadMentorship()
  ]);
}

// ── Helpers ──
function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isFutureDate(dateStr) {
  return dateStr && dateStr >= todayStr();
}

function toast(msg, isError = false) {
  const elNode = document.getElementById('toast');
  elNode.textContent = msg;
  elNode.className = isError ? 'toast error show' : 'toast show';
  setTimeout(() => { elNode.className = 'toast'; }, 3200);
}

function openModal(title, contentEl, wide = false) {
  document.getElementById('modal-title').textContent = title;
  const box = document.getElementById('modal-box');
  box.className = wide ? 'modal modal--wide' : 'modal';
  const body = document.getElementById('modal-body');
  body.replaceChildren(contentEl);
  document.getElementById('modal-overlay').classList.add('open');
}

function closeModal(e) {
  if (e && e.target !== e.currentTarget) return;
  document.getElementById('modal-overlay').classList.remove('open');
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2), v);
      } else if (k === 'className') {
        node.className = v;
      } else if (k === 'checked') {
        node.checked = Boolean(v);
      } else if (k === 'selected') {
        if (v) node.selected = true;
      } else if (v != null && v !== false) {
        node.setAttribute(k, v);
      }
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

function formGroup(labelText, inputEl, hint) {
  const g = el('div', { className: 'form-group' },
    el('label', null, labelText),
    inputEl
  );
  if (hint) g.appendChild(el('div', { className: 'form-hint' }, hint));
  return g;
}

function formRow(...groups) {
  return el('div', { className: 'form-row' }, ...groups);
}

function makeTagPill(text) {
  const removeBtn = el('button', { type: 'button' }, '\u00d7');
  removeBtn.addEventListener('click', () => pill.remove());
  const pill = el('span', { className: 'tag-pill' }, text, removeBtn);
  return pill;
}

function buildTagsWidget(initialTags = []) {
  const tagsContainer = el('div', { className: 'tags-container' });
  const tagsInput = el('input', { className: 'tags-input', placeholder: 'Type tag and press Enter' });
  tagsInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ',') return;
    e.preventDefault();
    const val = tagsInput.value.trim().replace(/,/g, '');
    if (!val) return;
    tagsContainer.insertBefore(makeTagPill(val), tagsInput);
    tagsInput.value = '';
  });
  (initialTags || []).forEach((t) => tagsContainer.appendChild(makeTagPill(t)));
  tagsContainer.appendChild(tagsInput);
  tagsContainer.addEventListener('click', () => tagsInput.focus());
  tagsContainer.getTags = () =>
    Array.from(tagsContainer.querySelectorAll('.tag-pill')).map((p) => p.firstChild.textContent.trim());
  return tagsContainer;
}

function buildImageUploadField(initialUrl, prefix, isRect = false, allowUrlInput = false) {
  const urlInput = el('input', {
    type: allowUrlInput ? 'text' : 'hidden',
    value: initialUrl || '',
    placeholder: allowUrlInput ? 'Paste image URL or upload file below' : ''
  });
  const area = el('div', { className: 'file-upload-area' });
  const wrap = el('div');
  const previewClass = isRect ? 'file-upload-preview file-upload-preview--rect' : 'file-upload-preview';

  const renderPreview = (url) => {
    const existing = area.querySelector('.file-upload-preview');
    const existingClear = area.querySelector('.clear-img-btn');
    if (existing) existing.remove();
    if (existingClear) existingClear.remove();
    if (url) {
      area.prepend(el('img', { className: previewClass, src: url, alt: '' }));
      area.appendChild(
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm clear-img-btn',
          onclick: () => {
            urlInput.value = '';
            renderPreview('');
          }
        }, 'Remove')
      );
    }
  };

  if (allowUrlInput) {
    urlInput.addEventListener('change', () => renderPreview(urlInput.value.trim()));
    wrap.appendChild(el('div', { style: 'margin-bottom:8px;' }, urlInput));
  }

  const fileInput = el('input', { type: 'file', accept: 'image/*' });
  fileInput.addEventListener('change', async () => {
    const url = await uploadFileRaw(fileInput, prefix);
    if (url) {
      urlInput.value = url;
      renderPreview(url);
    }
  });

  area.appendChild(fileInput);
  if (!allowUrlInput) area.appendChild(urlInput);
  renderPreview(initialUrl);
  wrap.appendChild(area);
  wrap.getValue = () => urlInput.value.trim() || null;
  return wrap;
}

// ── File Upload ──
async function uploadFileRaw(input, prefix) {
  const file = input.files[0];
  if (!file) return null;

  const formData = new FormData();
  formData.append('file', file);
  formData.append('prefix', prefix);

  try {
    const res = await fetch(`${API}/upload`, { method: 'POST', body: formData });
    if (!res.ok) throw new Error('Upload failed');
    const data = await res.json();
    toast('File uploaded');
    return data.url;
  } catch {
    toast('Upload failed', true);
    return null;
  }
}

// =====================================================================
// EVENTS (UNIFIED WITH SPEAKERS/RESOURCES + SPONSORS + OPTIONAL FLYER)
// =====================================================================

async function loadEvents() {
  try {
    const res = await fetch(`${API}/events?all=1`);
    if (!res.ok) throw new Error('Load failed');
    events = await res.json();
    const ids = new Set(events.map((e) => e.id));
    selectedEventIds.forEach((id) => { if (!ids.has(id)) selectedEventIds.delete(id); });
    renderEvents();
  } catch {
    document.getElementById('events-list').textContent = 'Failed to load events.';
  }
}

function filteredEvents() {
  if (eventFilter === 'hidden') return events.filter((e) => e.hidden);
  if (eventFilter === 'visible') return events.filter((e) => !e.hidden);
  return events;
}

function renderEventToolbar() {
  const bar = document.getElementById('events-toolbar');
  bar.replaceChildren();
  if (!events.length) return;

  const shown = filteredEvents();
  const count = selectedEventIds.size;
  const hiddenCount = events.filter((e) => e.hidden).length;

  const filterSelect = el('select', { 'aria-label': 'Filter events by visibility' },
    el('option', { value: 'all', selected: eventFilter === 'all' }, `All events (${events.length})`),
    el('option', { value: 'visible', selected: eventFilter === 'visible' }, `Visible (${events.length - hiddenCount})`),
    el('option', { value: 'hidden', selected: eventFilter === 'hidden' }, `Hidden (${hiddenCount})`)
  );
  filterSelect.addEventListener('change', () => {
    eventFilter = filterSelect.value;
    // Never leave events selected that are filtered out of view
    const ids = new Set(filteredEvents().map((e) => e.id));
    selectedEventIds.forEach((id) => { if (!ids.has(id)) selectedEventIds.delete(id); });
    renderEvents();
  });

  const selectAll = el('input', { type: 'checkbox', checked: shown.length > 0 && count === shown.length });
  selectAll.disabled = !shown.length;
  selectAll.indeterminate = count > 0 && count < shown.length;
  selectAll.addEventListener('change', () => {
    selectedEventIds.clear();
    if (selectAll.checked) shown.forEach((e) => selectedEventIds.add(e.id));
    renderEvents();
  });

  const action = (label, onclick, className = 'btn-secondary btn-sm') => {
    const btn = el('button', { type: 'button', className, onclick }, label);
    btn.disabled = !count;
    return btn;
  };

  bar.append(
    el('label', { className: 'form-checkbox' }, selectAll, count ? `${count} selected` : 'Select all'),
    filterSelect,
    el('div', { className: 'bulk-actions' },
      action('Hide', () => bulkSetHidden(true)),
      action('Show on site', () => bulkSetHidden(false)),
      action('Edit selected', showBulkEditForm, 'btn-primary btn-sm')
    )
  );
}

async function patchEvents(ids, changes) {
  const res = await fetch(`${API}/events`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, changes })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error updating events');
  return data.updated;
}

function eventCountLabel(n) {
  return `${n} ${n === 1 ? 'event' : 'events'}`;
}

async function setEventsHidden(ids, hidden) {
  try {
    const n = await patchEvents(ids, { hidden });
    toast(`${eventCountLabel(n)} ${hidden ? 'hidden' : 'now visible on the site'}`);
    selectedEventIds.clear();
    await loadEvents();
  } catch (err) {
    toast(err.message, true);
  }
}

function bulkSetHidden(hidden) {
  const ids = Array.from(selectedEventIds);
  if (!hidden && !confirm(`Make ${eventCountLabel(ids.length)} visible on the public site?`)) return;
  setEventsHidden(ids, hidden);
}

function showBulkEditForm() {
  const ids = Array.from(selectedEventIds);
  if (!ids.length) return;

  const yesNo = (yes, no) => el('select', null, el('option', { value: 'true' }, yes), el('option', { value: 'false' }, no));
  const text = (placeholder) => el('input', { type: 'text', placeholder });
  const asBool = (v) => v === 'true';
  const asOptional = (v) => v.trim() || null;
  const asText = (v) => v.trim();

  const fields = [
    { key: 'hidden', label: 'Visibility', input: yesNo('Hidden', 'Visible on site'), read: asBool },
    {
      key: 'type',
      label: 'Event type',
      input: el('select', null,
        el('option', { value: 'chapter' }, 'Chapter Meeting'),
        el('option', { value: 'holiday' }, 'Holiday Meeting'),
        el('option', { value: 'community' }, 'Community / Sister Group Event')
      ),
      read: asText
    },
    { key: 'is_external', label: 'External event', input: yesNo('Yes, hosted by another group', 'No, hosted by the chapter'), read: asBool },
    { key: 'show_on_home', label: 'Community event on home page', input: yesNo('Show on home page', 'Community Calendar only'), read: asBool },
    { key: 'host_org', label: 'Hosting organization', input: text('Leave blank to clear'), read: asOptional },
    { key: 'cost', label: 'Cost', input: text('e.g. Free, $50. Leave blank to clear'), read: asOptional },
    { key: 'location', label: 'Location', input: text('Required'), read: asText },
    { key: 'start_time', label: 'Start time', input: text('10:00 AM or TBA'), read: asText },
    { key: 'end_time', label: 'End time', input: text('2:00 PM or TBA'), read: asText },
    { key: 'cpe_credits', label: 'CPE credits', input: text('e.g. 4 CPEs. Leave blank to clear'), read: asOptional },
    { key: 'parking_info', label: 'Venue and parking tip', input: text('Leave blank to clear'), read: asOptional },
    { key: 'rsvp_enabled', label: 'Built-in RSVP form', input: yesNo('On', 'Off'), read: asBool }
  ];

  const rows = fields.map((f) => {
    f.apply = el('input', { type: 'checkbox' });
    f.input.disabled = true;
    f.input.setAttribute('aria-label', f.label);
    f.apply.addEventListener('change', () => { f.input.disabled = !f.apply.checked; });
    return el('div', { className: 'bulk-field form-group' },
      el('label', { className: 'form-checkbox' }, f.apply, f.label),
      f.input
    );
  });

  const submitBtn = el('button', { type: 'submit', className: 'btn-primary' }, `Apply to ${eventCountLabel(ids.length)}`);
  const form = el('form', null,
    el('p', { className: 'form-section-hint' }, 'Check the fields you want to change. Unchecked fields keep their current value on each event.'),
    ...rows,
    el('div', { className: 'form-actions' },
      el('button', { type: 'button', className: 'btn-secondary', onclick: () => closeModal() }, 'Cancel'),
      submitBtn
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const changes = {};
    fields.filter((f) => f.apply.checked).forEach((f) => { changes[f.key] = f.read(f.input.value); });
    if (!Object.keys(changes).length) {
      toast('Check at least one field to change', true);
      return;
    }
    submitBtn.disabled = true;
    try {
      const n = await patchEvents(ids, changes);
      closeModal();
      toast(`${eventCountLabel(n)} updated`);
      selectedEventIds.clear();
      await loadEvents();
    } catch (err) {
      toast(err.message, true);
    } finally {
      submitBtn.disabled = false;
    }
  });

  openModal(`Edit ${eventCountLabel(ids.length)}`, form);
}

function renderEvents() {
  const list = document.getElementById('events-list');
  list.replaceChildren();
  renderEventToolbar();
  if (!events.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No events yet. Click "+ Add Event" to create one.'));
    return;
  }

  const shown = filteredEvents();
  if (!shown.length) {
    list.appendChild(el('p', { className: 'loading' }, `No ${eventFilter} events.`));
    return;
  }

  const upcoming = shown.filter((e) => isFutureDate(e.date)).sort((a, b) => a.date.localeCompare(b.date));
  const past = shown.filter((e) => !isFutureDate(e.date)).sort((a, b) => b.date.localeCompare(a.date));

  const renderEventRow = (ev, isUpcoming) => {
    const presCount = (ev.presentations || []).length;
    const sponCount = (ev.sponsors || []).length;
    const rsvpCount = ev.rsvp_count || 0;
    const slidesCount = (ev.presentations || []).filter((p) => p.slides || p.video).length;

    const pills = [
      ev.hidden ? el('span', { className: 'badge badge--red' }, 'Hidden') : null,
      ev.is_external
        ? el('span', { className: 'badge badge--amber' }, ev.host_org ? `Sister Group · ${ev.host_org}` : 'External Community Event')
        : el('span', { className: isUpcoming ? 'badge badge--green' : 'badge badge--muted' }, ev.type),
      ev.is_external && ev.show_on_home ? el('span', { className: 'badge badge--green' }, 'On home page') : null,
      ev.cpe_credits ? el('span', { className: 'badge badge--green' }, ev.cpe_credits) : null,
      !ev.is_external ? el('span', { className: 'badge badge--navy' }, `${rsvpCount} ${rsvpCount === 1 ? 'RSVP' : 'RSVPs'}`) : null,
      el('span', { className: 'badge badge--navy' }, `${presCount} ${presCount === 1 ? 'Speaker/Talk' : 'Speakers/Talks'}`),
      el('span', { className: 'badge badge--navy' }, `${sponCount} ${sponCount === 1 ? 'Sponsor' : 'Sponsors'}`)
    ].filter(Boolean);
    if (slidesCount > 0) {
      pills.push(el('span', { className: 'badge badge--green' }, `${slidesCount} with Slides/Video`));
    }
    if (ev.image) {
      pills.push(el('span', { className: 'badge badge--muted' }, 'Flyer attached'));
    }

    const selectCb = el('input', {
      type: 'checkbox',
      className: 'item-card-select',
      checked: selectedEventIds.has(ev.id),
      'aria-label': `Select ${ev.title}`
    });
    selectCb.addEventListener('change', () => {
      if (selectCb.checked) selectedEventIds.add(ev.id);
      else selectedEventIds.delete(ev.id);
      renderEventToolbar();
    });

    const classes = ['item-card', isUpcoming && 'item-card--upcoming', ev.hidden && 'item-card--hidden'].filter(Boolean).join(' ');
    return el('div', { className: classes },
      selectCb,
      ev.image ? el('img', { className: 'item-card-thumb', src: ev.image, alt: ev.title }) : null,
      el('div', { className: 'item-card-info' },
        el('div', { className: 'item-card-title' }, ev.title),
        el('div', { className: 'item-card-meta' },
          el('span', null, ev.end_date ? `${ev.date} to ${ev.end_date}` : ev.date),
          el('span', null, `${ev.start_time} - ${ev.end_time}`),
          el('span', null, ev.location)
        ),
        el('div', { className: 'item-card-pills' }, ...pills)
      ),
      el('div', { className: 'item-card-actions' },
        el('button', { className: 'btn-secondary btn-sm', onclick: () => showRsvpsModal(ev) }, `RSVPs (${rsvpCount})`),
        el('button', { className: 'btn-secondary btn-sm', onclick: () => showCopyPostModal(ev) }, 'Copy Post'),
        el('button', { className: 'btn-secondary btn-sm', onclick: () => setEventsHidden([ev.id], !ev.hidden) }, ev.hidden ? 'Show' : 'Hide'),
        el('button', { className: 'btn-secondary', onclick: () => showEventForm(ev.id) }, 'Manage'),
        el('button', { className: 'btn-danger', onclick: () => deleteEvent(ev.id) }, 'Delete')
      )
    );
  };

  if (upcoming.length) {
    list.appendChild(el('div', { className: 'list-group-label' }, `Upcoming (${upcoming.length})`));
    upcoming.forEach((ev) => list.appendChild(renderEventRow(ev, true)));
  }
  if (past.length) {
    list.appendChild(el('div', { className: 'list-group-label' }, `Past Events (${past.length})`));
    past.forEach((ev) => list.appendChild(renderEventRow(ev, false)));
  }
}

function showEventForm(id) {
  const ev = id ? events.find((x) => x.id === id) : null;
  const formTitle = ev ? `Manage Event: ${ev.title}` : 'Add Event';

  // ── Basic Event Fields ──
  const titleInput = el('input', { name: 'title', required: true, value: ev?.title || '', placeholder: 'e.g. ISC2 Tampa Bay Holiday Meeting' });
  const dateInput = el('input', { name: 'date', type: 'date', required: true, value: ev?.date || '' });
  const endDateInput = el('input', { name: 'endDate', type: 'date', value: ev?.end_date || '' });
  const startTimeInput = el('input', { name: 'startTime', required: true, value: ev?.start_time || '10:00 AM', placeholder: '10:00 AM' });
  const endTimeInput = el('input', { name: 'endTime', required: true, value: ev?.end_time || '2:00 PM', placeholder: '2:00 PM' });
  const locationInput = el('input', { name: 'location', required: true, value: ev?.location || 'Stetson Tampa Law Center, 1700 N Tampa St, Tampa, FL 33602' });
  const descInput = el('textarea', { name: 'description', placeholder: 'Event summary, networking details, food/gifts, open to guests, etc.' }, ev?.description || '');
  const urlInput = el('input', { name: 'url', type: 'url', value: ev?.url || '', placeholder: 'https://...' });
  const cpeInput = el('input', { name: 'cpeCredits', value: ev ? (ev.cpe_credits || '') : '4 CPEs', placeholder: 'e.g. 4 CPEs or 8 CPEs' });
  const DEFAULT_FOOD = 'Breakfast and lunch included';
  const foodInput = el('input', { name: 'food', value: ev ? (ev.food || '') : DEFAULT_FOOD, placeholder: 'e.g. Breakfast and lunch included' });
  const membersOnlyCb = el('input', { type: 'checkbox', checked: Boolean(ev?.members_only) });
  const parkingInput = el('input', { name: 'parkingInfo', value: ev?.parking_info || '', placeholder: 'e.g. Free parking at Stetson Law Center; doors open at 9:30 AM' });
  const rsvpEnabledCb = el('input', { type: 'checkbox', checked: ev ? ev.rsvp_enabled !== 0 : true });
  const hiddenCb = el('input', { type: 'checkbox', checked: Boolean(ev?.hidden) });
  const autoPostUpdateCb = el('input', { type: 'checkbox', checked: !ev });
  // On for new events, off for edits so fixing a typo does not re-announce
  const postToDiscordCb = el('input', { type: 'checkbox', checked: !ev });
  const isExternalCb = el('input', { type: 'checkbox', checked: Boolean(ev?.is_external) });
  const showOnHomeCb = el('input', { type: 'checkbox', checked: Boolean(ev?.show_on_home) });
  const hostOrgInput = el('input', { name: 'hostOrg', value: ev?.host_org || '', placeholder: 'e.g. OWASP Tampa, DC813, WiCyS Tampa Bay' });
  const costInput = el('input', { name: 'cost', value: ev?.cost || '', placeholder: 'e.g. Free, $50, Varies, Unknown', list: 'event-cost-options' });
  const registerUrlInput = el('input', { name: 'registerUrl', type: 'url', value: ev?.register_url || '', placeholder: 'https://... (defaults to the External Event URL)' });
  const typeSelect = el('select', { name: 'type', required: true },
    el('option', { value: 'chapter', selected: ev?.type === 'chapter' || !ev }, 'Chapter Meeting'),
    el('option', { value: 'holiday', selected: ev?.type === 'holiday' }, 'Holiday Meeting'),
    el('option', { value: 'community', selected: ev?.type === 'community' }, 'Community / Sister Group Event')
  );
  const hostOrgGroup = formGroup('Hosting Organization (for external / sister group events)', hostOrgInput, 'Shown clearly as "Hosted by <Organization>" so visitors know it is not an official ISC2 Tampa Bay event.');
  const externalFields = el('div', null,
    hostOrgGroup,
    el('datalist', { id: 'event-cost-options' },
      ...['Free', 'Varies', 'Unknown'].map((v) => el('option', { value: v }))
    ),
    formRow(
      formGroup('Cost', costInput, '"Free" shows a green badge, "Varies" a blue badge, and a price an amber badge. Blank or "Unknown" shows "Cost unknown: check with host". You can add detail, e.g. "Varies by ticket type".'),
      formGroup('Registration URL (optional)', registerUrlInput, 'Used by the "Register with External Host" button.')
    ),
    el('div', { className: 'form-group' },
      el('label', { className: 'form-checkbox' }, showOnHomeCb, 'Also feature on the home page'),
      el('div', { className: 'form-hint' }, 'Community events always appear on the Community Calendar. Tick this to also list it on the home page.')
    )
  );
  externalFields.style.display = isExternalCb.checked ? '' : 'none';

  isExternalCb.addEventListener('change', () => {
    const ext = isExternalCb.checked;
    externalFields.style.display = ext ? '' : 'none';
    if (ext) {
      typeSelect.value = 'community';
      rsvpEnabledCb.checked = false;
      if (cpeInput.value === '4 CPEs') cpeInput.value = '';
      if (foodInput.value === DEFAULT_FOOD) foodInput.value = '';
    }
  });
  // Stubs only need a title and date; blank times and location are saved as TBA
  const syncHiddenState = () => {
    [startTimeInput, endTimeInput, locationInput].forEach((input) => { input.required = !hiddenCb.checked; });
    if (hiddenCb.checked) autoPostUpdateCb.checked = false;
    autoPostUpdateCb.disabled = hiddenCb.checked;
    if (hiddenCb.checked) postToDiscordCb.checked = false;
    postToDiscordCb.disabled = hiddenCb.checked;
  };
  hiddenCb.addEventListener('change', syncHiddenState);
  syncHiddenState();
  const flyerUpload = buildImageUploadField(ev?.image || '', 'events', true);

  // ── Inline Speakers & Resources Editor ──
  const speakerDrafts = (ev?.presentations || []).map((p) => ({
    id: p.id || null,
    title: p.title || '',
    speaker: p.speaker || '',
    speakerRole: p.speaker_role || '',
    linkedin: p.linkedin || '',
    description: p.description || '',
    slides: p.slides || '',
    video: p.video || '',
    image: p.image || '',
    tags: Array.isArray(p.tags) ? [...p.tags] : []
  }));

  const speakersListEl = el('div', { className: 'subitem-list' });

  function renderSpeakerEditors() {
    speakersListEl.replaceChildren();
    if (!speakerDrafts.length) {
      speakersListEl.appendChild(
        el('p', { className: 'form-hint', style: 'margin:0;' }, 'No speakers or resources added yet. Click "+ Add Speaker / Resource" to attach talks, headshots, or slides to this event.')
      );
      return;
    }

    speakerDrafts.forEach((draft, idx) => {
      const talkTitleInput = el('input', { value: draft.title, placeholder: 'Talk or resource title *', required: true });
      talkTitleInput.addEventListener('input', () => { draft.title = talkTitleInput.value; });

      const speakerNameInput = el('input', { value: draft.speaker, placeholder: 'Speaker full name (leave blank for chapter deck)' });
      speakerNameInput.addEventListener('input', () => { draft.speaker = speakerNameInput.value; });

      const speakerRoleInput = el('input', { value: draft.speakerRole || '', placeholder: 'e.g. Principal Security Engineer, Acme Corp' });
      speakerRoleInput.addEventListener('input', () => { draft.speakerRole = speakerRoleInput.value; });

      const linkedinInput = el('input', { type: 'url', value: draft.linkedin, placeholder: 'https://linkedin.com/in/...' });
      linkedinInput.addEventListener('input', () => { draft.linkedin = linkedinInput.value; });

      const abstractInput = el('textarea', { placeholder: 'Short talk abstract or summary (optional)' }, draft.description);
      abstractInput.addEventListener('input', () => { draft.description = abstractInput.value; });

      const slidesInput = el('input', { value: draft.slides, placeholder: 'Google Slides link or upload below (optional until after event)' });
      slidesInput.addEventListener('input', () => { draft.slides = slidesInput.value; });

      const slidesFile = el('input', { type: 'file', accept: '.pdf,.pptx,.ppt,.key' });
      slidesFile.addEventListener('change', async () => {
        const url = await uploadFileRaw(slidesFile, 'slides');
        if (url) {
          slidesInput.value = url;
          draft.slides = url;
        }
      });

      const videoInput = el('input', { type: 'url', value: draft.video, placeholder: 'YouTube / recording link (optional)' });
      videoInput.addEventListener('input', () => { draft.video = videoInput.value; });

      const headshotField = buildImageUploadField(draft.image, 'headshots', false);
      const origGetValue = headshotField.getValue;
      // Keep draft.image synced on submit via reference
      draft._getHeadshot = origGetValue;

      const tagsWidget = buildTagsWidget(draft.tags);
      draft._getTags = tagsWidget.getTags;

      const card = el('div', { className: 'subitem-card' },
        el('div', { className: 'subitem-header' },
          el('span', { className: 'subitem-label' }, `Speaker / Resource #${idx + 1}`),
          el('div', { className: 'subitem-controls' },
            idx > 0 ? el('button', {
              type: 'button',
              className: 'btn-secondary btn-sm',
              onclick: () => {
                syncDraftWidgets();
                const tmp = speakerDrafts[idx - 1];
                speakerDrafts[idx - 1] = speakerDrafts[idx];
                speakerDrafts[idx] = tmp;
                renderSpeakerEditors();
              }
            }, '↑') : null,
            idx < speakerDrafts.length - 1 ? el('button', {
              type: 'button',
              className: 'btn-secondary btn-sm',
              onclick: () => {
                syncDraftWidgets();
                const tmp = speakerDrafts[idx + 1];
                speakerDrafts[idx + 1] = speakerDrafts[idx];
                speakerDrafts[idx] = tmp;
                renderSpeakerEditors();
              }
            }, '↓') : null,
            el('button', {
              type: 'button',
              className: 'btn-danger btn-sm',
              onclick: () => {
                syncDraftWidgets();
                speakerDrafts.splice(idx, 1);
                renderSpeakerEditors();
              }
            }, 'Remove')
          )
        ),
        formGroup('Talk / Resource Title *', talkTitleInput),
        formRow(
          formGroup('Speaker Name', speakerNameInput),
          formGroup('Title & Company (optional)', speakerRoleInput)
        ),
        formGroup('Speaker LinkedIn URL', linkedinInput),
        formGroup('Speaker Headshot', headshotField),
        formGroup('Abstract / Summary', abstractInput),
        formRow(
          formGroup('Slides URL (or upload below)', slidesInput),
          formGroup('Recording / Video URL', videoInput)
        ),
        el('div', { className: 'form-group' },
          el('div', { className: 'file-upload-area' },
            el('span', { className: 'form-hint', style: 'margin:0;' }, 'Upload slide file:'),
            slidesFile
          )
        ),
        formGroup('Topic Tags', tagsWidget)
      );

      speakersListEl.appendChild(card);
    });
  }

  function syncDraftWidgets() {
    speakerDrafts.forEach((d) => {
      if (d._getHeadshot) d.image = d._getHeadshot() || '';
      if (d._getTags) d.tags = d._getTags();
    });
  }

  renderSpeakerEditors();

  // ── Inline Sponsor Picker + Quick Add ──
  const selectedSponsorIds = new Set((ev?.sponsors || []).map((s) => s.id));
  const sponsorPickerEl = el('div', { className: 'sponsor-picker-grid' });
  const quickSponsorHolder = el('div');

  function renderSponsorPicker() {
    sponsorPickerEl.replaceChildren();
    if (!sponsors.length) {
      sponsorPickerEl.appendChild(
        el('p', { className: 'form-hint', style: 'grid-column:1/-1;margin:0;' }, 'No sponsors saved yet. Use "+ Quick-Add Sponsor" below to create one.')
      );
      return;
    }
    sponsors.forEach((sp) => {
      const isSelected = selectedSponsorIds.has(sp.id);
      const cb = el('input', { type: 'checkbox', checked: isSelected });
      const pick = el('label', { className: isSelected ? 'sponsor-pick selected' : 'sponsor-pick' },
        cb,
        sp.logo ? el('img', { className: 'sponsor-pick-logo', src: sp.logo, alt: sp.name }) : null,
        el('span', { className: 'sponsor-pick-name' }, sp.name)
      );
      cb.addEventListener('change', () => {
        if (cb.checked) {
          selectedSponsorIds.add(sp.id);
          pick.classList.add('selected');
        } else {
          selectedSponsorIds.delete(sp.id);
          pick.classList.remove('selected');
        }
      });
      sponsorPickerEl.appendChild(pick);
    });
  }

  function toggleQuickSponsor() {
    if (quickSponsorHolder.children.length) {
      quickSponsorHolder.replaceChildren();
      return;
    }
    const spName = el('input', { placeholder: 'Sponsor company name *' });
    const spUrl = el('input', { type: 'url', placeholder: 'https://sponsor-website.com' });
    const spSummary = el('textarea', { placeholder: '1–2 sentence sponsor summary (optional)' });
    const spLogo = buildImageUploadField('', 'sponsors', true, true);
    const spAnnual = el('input', { type: 'checkbox' });
    const spShowName = el('input', { type: 'checkbox' });
    const saveSpBtn = el('button', {
      type: 'button',
      className: 'btn-primary btn-sm',
      onclick: async () => {
        if (!spName.value.trim()) {
          toast('Sponsor name is required', true);
          return;
        }
        saveSpBtn.disabled = true;
        try {
          const res = await fetch(`${API}/sponsors`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: spName.value.trim(),
              url: spUrl.value.trim() || null,
              summary: spSummary.value.trim() || null,
              logo: spLogo.getValue(),
              isAnnual: spAnnual.checked,
              showName: spShowName.checked
            })
          });
          if (!res.ok) throw new Error('Failed');
          const created = await res.json();
          sponsors.push(created);
          selectedSponsorIds.add(created.id);
          renderSponsors();
          renderSponsorPicker();
          quickSponsorHolder.replaceChildren();
          toast(`Added sponsor "${created.name}"`);
        } catch {
          toast('Error adding sponsor', true);
        } finally {
          saveSpBtn.disabled = false;
        }
      }
    }, 'Save & Attach Sponsor');

    const box = el('div', { className: 'quick-sponsor-box' },
      formRow(
        formGroup('Sponsor Name *', spName),
        formGroup('Website URL', spUrl)
      ),
      formGroup('Sponsor Logo', spLogo),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, spShowName, 'Show company name next to the logo (for logos without text)')
      ),
      formGroup('Short Summary', spSummary),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, spAnnual, 'Also list as an Annual Chapter Sponsor')
      ),
      el('div', { style: 'display:flex;gap:8px;justify-content:flex-end;margin-top:12px;' },
        el('button', { type: 'button', className: 'btn-secondary btn-sm', onclick: () => quickSponsorHolder.replaceChildren() }, 'Cancel'),
        saveSpBtn
      )
    );
    quickSponsorHolder.appendChild(box);
  }

  renderSponsorPicker();

  // ── Assemble Unified Form ──
  const submitBtn = el('button', { type: 'submit', className: 'btn-primary' }, ev ? 'Save Event Changes' : 'Create Event');

  const form = el('form', null,
    // Section 1: Event Details
    el('div', { className: 'form-section' },
      el('div', { className: 'form-section-header' },
        el('span', { className: 'form-section-title' }, '1. Event Details')
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, hiddenCb, 'Hidden (only visible here in admin)'),
        el('div', { className: 'form-hint' }, 'Use for stubs and drafts. Only a title and date are needed; blank times and location are saved as TBA.')
      ),
      formGroup('Event Title *', titleInput),
      formRow(
        formGroup('Start Date *', dateInput),
        formGroup('End Date (optional)', endDateInput, 'Multi-day events only')
      ),
      formRow(
        formGroup('Start Time *', startTimeInput),
        formGroup('End Time *', endTimeInput)
      ),
      formRow(
        formGroup('Location *', locationInput),
        formGroup('Event Type *', typeSelect)
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, isExternalCb, 'External / Sister Group Event (not hosted by ISC2 Tampa Bay)')
      ),
      externalFields,
      formGroup('Event Summary / Details', descInput),
      formRow(
        formGroup('CPE Credits Badge (optional)', cpeInput, 'e.g. 4 CPEs, 6 CPEs'),
        formGroup('External Event URL (optional)', urlInput, 'LinkedIn event, Eventbrite, BSides site, etc.')
      ),
      formGroup('Venue & Parking Tip (optional)', parkingInput, 'Helps first-time attendees know where to park and when doors open'),
      formGroup('Food (optional)', foodInput, 'Shown in the Discord post. Leave blank if no food is provided.'),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, membersOnlyCb, 'Members only (not open to guests)'),
        el('div', { className: 'form-hint' }, 'Chapter events are otherwise shown as free and open to members and guests.')
      ),
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, rsvpEnabledCb, 'Enable built-in RSVP form (captures attendee headcount + optional ISC2 ID for CPE reporting)')
      ),
      !ev ? el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, autoPostUpdateCb, 'Also post announcement to News & Updates (editable anytime in the Updates tab)')
      ) : null,
      el('div', { className: 'form-group' },
        el('label', { className: 'form-checkbox' }, postToDiscordCb, ev ? 'Post this event to the chapter Discord when saved' : 'Post this event to the chapter Discord'),
        el('div', { className: 'form-hint' }, 'Sends a summary (date, time, location, cost, speakers, and links) to the Discord announcements channel. Not available while the event is hidden.')
      ),
      formGroup('Event Flyer / Image (optional)', flyerUpload, 'Displays as a preview thumbnail with click-to-zoom on the event card.')
    ),

    // Section 2: Speakers & Resources
    el('div', { className: 'form-section' },
      el('div', { className: 'form-section-header' },
        el('span', { className: 'form-section-title' }, '2. Speakers & Resources'),
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          onclick: () => {
            syncDraftWidgets();
            speakerDrafts.push({
              id: null, title: '', speaker: '', speakerRole: '', linkedin: '', description: '', slides: '', video: '', image: '', tags: []
            });
            renderSpeakerEditors();
          }
        }, '+ Add Speaker / Resource')
      ),
      el('p', { className: 'form-section-hint' }, 'Add speakers now to feature them on the homepage. Come back after the meeting to attach slides & recordings.'),
      speakersListEl
    ),

    // Section 3: Sponsors
    el('div', { className: 'form-section' },
      el('div', { className: 'form-section-header' },
        el('span', { className: 'form-section-title' }, '3. Event Sponsors'),
        el('button', { type: 'button', className: 'btn-secondary btn-sm', onclick: toggleQuickSponsor }, '+ Quick-Add Sponsor')
      ),
      el('p', { className: 'form-section-hint' }, 'Select sponsors supporting this event. Their logos, summaries, and links will display on the event card.'),
      sponsorPickerEl,
      quickSponsorHolder
    ),

    el('div', { className: 'form-actions' },
      el('button', { type: 'button', className: 'btn-secondary', onclick: () => closeModal() }, 'Cancel'),
      submitBtn
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    syncDraftWidgets();

    const cleanedPresentations = speakerDrafts
      .filter((d) => d.title && d.title.trim())
      .map((d) => ({
        id: d.id || undefined,
        title: d.title.trim(),
        speaker: (d.speaker || '').trim(),
        speakerRole: (d.speakerRole || '').trim() || null,
        linkedin: d.linkedin || null,
        description: d.description || null,
        slides: d.slides || null,
        video: d.video || null,
        image: d.image || null,
        tags: d.tags || []
      }));

    const body = {
      title: titleInput.value.trim(),
      date: dateInput.value,
      endDate: endDateInput.value || null,
      startTime: startTimeInput.value.trim(),
      endTime: endTimeInput.value.trim(),
      location: locationInput.value.trim(),
      type: typeSelect.value,
      description: descInput.value.trim() || null,
      url: urlInput.value.trim() || null,
      image: flyerUpload.getValue(),
      cpeCredits: cpeInput.value.trim() || null,
      parkingInfo: parkingInput.value.trim() || null,
      food: foodInput.value.trim() || null,
      membersOnly: membersOnlyCb.checked,
      rsvpEnabled: rsvpEnabledCb.checked,
      hidden: hiddenCb.checked,
      autoPostUpdate: !id && autoPostUpdateCb.checked,
      postToDiscord: postToDiscordCb.checked && !hiddenCb.checked,
      isExternal: isExternalCb.checked,
      showOnHome: isExternalCb.checked && showOnHomeCb.checked,
      hostOrg: isExternalCb.checked ? (hostOrgInput.value.trim() || null) : null,
      cost: isExternalCb.checked ? (costInput.value.trim() || null) : null,
      registerUrl: isExternalCb.checked ? (registerUrlInput.value.trim() || null) : null,
      sponsorIds: Array.from(selectedSponsorIds),
      presentations: cleanedPresentations
    };
    if (id) body.id = id;

    submitBtn.disabled = true;
    try {
      const res = await fetch(`${API}/events`, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('Save failed');
      const saved = await res.json().catch(() => ({}));
      closeModal();
      const discordNote = {
        posted: ' and posted to Discord',
        not_configured: ', but Discord is not set up (DISCORD_WEBHOOK_URL)',
        failed: ', but the Discord post failed',
        hidden: ', not posted to Discord because it is hidden'
      }[saved.discord] || '';
      const base = id ? 'Event updated' : (autoPostUpdateCb.checked ? 'Event created & posted to News & Updates' : 'Event created');
      toast(base + discordNote, saved.discord === 'failed' || saved.discord === 'not_configured');
      await Promise.allSettled([loadEvents(), loadPresentations(), loadSponsors(), loadUpdates()]);
    } catch {
      toast('Error saving event', true);
    } finally {
      submitBtn.disabled = false;
    }
  });

  openModal(formTitle, form, true);
}

async function deleteEvent(id) {
  if (!confirm('Delete this event? Any uploaded slides/presentations will remain in All Resources as standalone items.')) return;
  try {
    await fetch(`${API}/events?id=${id}`, { method: 'DELETE' });
    toast('Event deleted');
    await Promise.allSettled([loadEvents(), loadPresentations(), loadSponsors()]);
  } catch {
    toast('Error deleting event', true);
  }
}

// =====================================================================
// UPDATES & CRITICAL ANNOUNCEMENTS
// =====================================================================

async function loadUpdates() {
  try {
    const res = await fetch(`${API}/updates?all=1`);
    updates = await res.json();
    renderUpdates();
  } catch {
    document.getElementById('updates-list').textContent = 'Failed to load updates.';
  }
}

function renderUpdates() {
  const list = document.getElementById('updates-list');
  list.replaceChildren();
  if (!updates.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No updates posted yet. Click "+ Post Update" to share chapter news or a top-bar alert.'));
    return;
  }
  const today = todayStr();
  for (const u of updates) {
    const isExpired = u.expires_at && u.expires_at < today;
    const isCritical = u.level === 'critical';
    const badges = [
      isCritical
        ? el('span', { className: 'badge badge--amber' }, 'Critical Top-Bar Banner')
        : el('span', { className: 'badge badge--green' }, 'General Update')
    ];
    if (u.pinned) badges.push(el('span', { className: 'badge badge--navy' }, 'Pinned'));
    if (!u.published) badges.push(el('span', { className: 'badge badge--muted' }, 'Draft'));
    if (isExpired) badges.push(el('span', { className: 'badge badge--red' }, `Expired ${u.expires_at}`));
    else if (u.expires_at) badges.push(el('span', { className: 'badge badge--muted' }, `Expires ${u.expires_at}`));

    list.appendChild(
      el('div', { className: isCritical ? 'item-card item-card--critical' : 'item-card' },
        el('div', { className: 'item-card-info' },
          el('div', { className: 'item-card-title' }, u.title, ...badges),
          u.body ? el('p', { style: 'font-size:13px;color:var(--body-text);margin:4px 0 6px;' }, u.body) : null,
          el('div', { className: 'item-card-meta' },
            el('span', null, `Date: ${u.date}`),
            u.link_url ? el('span', null, `Link: ${u.link_text || u.link_url}`) : null
          )
        ),
        el('div', { className: 'item-card-actions' },
          el('button', { className: 'btn-secondary', onclick: () => showUpdateForm(u.id) }, 'Edit'),
          el('button', { className: 'btn-danger', onclick: () => deleteUpdate(u.id) }, 'Delete')
        )
      )
    );
  }
}

function showUpdateForm(id) {
  const u = id ? updates.find((x) => x.id === id) : null;
  const formTitle = u ? 'Edit Update' : 'Post Update';

  const titleInput = el('input', { required: true, value: u?.title || '', placeholder: 'e.g. Call for Speakers Open for Q1 2027' });
  const bodyInput = el('textarea', { placeholder: 'Short details shown on the homepage card (or secondary text in banner)' }, u?.body || '');
  const dateInput = el('input', { type: 'date', required: true, value: u?.date || todayStr() });
  const expiresInput = el('input', { type: 'date', value: u?.expires_at || '' });
  const levelSelect = el('select', null,
    el('option', { value: 'general', selected: !u || u.level === 'general' }, 'General Update (Homepage Updates section)'),
    el('option', { value: 'critical', selected: u?.level === 'critical' }, 'Critical Announcement (Site-wide top bar)')
  );
  const linkUrlInput = el('input', { type: 'url', value: u?.link_url || '', placeholder: 'https://... or /cfp/' });
  // Allow relative URLs too by using type="text"
  linkUrlInput.type = 'text';
  const linkTextInput = el('input', { value: u?.link_text || '', placeholder: 'e.g. Submit a Talk →' });
  const pinnedCb = el('input', { type: 'checkbox', checked: Boolean(u?.pinned) });
  const publishedCb = el('input', { type: 'checkbox', checked: u ? Boolean(u.published) : true });

  const form = el('form', null,
    formGroup('Headline *', titleInput),
    formGroup('Placement / Priority *', levelSelect, 'Critical announcements appear in the top bar across every page. General updates show in the homepage Chapter Updates section.'),
    formGroup('Details / Summary', bodyInput),
    formRow(
      formGroup('Publish Date *', dateInput),
      formGroup('Auto-Hide After Date (optional)', expiresInput, 'Automatically hides once this date passes')
    ),
    formRow(
      formGroup('Link URL (optional)', linkUrlInput, 'Full URL or site path like /cfp/'),
      formGroup('Link Label (optional)', linkTextInput)
    ),
    el('div', { className: 'form-row', style: 'margin-top:8px;' },
      el('label', { className: 'form-checkbox' }, pinnedCb, 'Pin to top'),
      el('label', { className: 'form-checkbox' }, publishedCb, 'Published (visible on live site)')
    ),
    el('div', { className: 'form-actions' },
      el('button', { type: 'button', className: 'btn-secondary', onclick: () => closeModal() }, 'Cancel'),
      el('button', { type: 'submit', className: 'btn-primary' }, u ? 'Save Update' : 'Post Update')
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      title: titleInput.value.trim(),
      body: bodyInput.value.trim() || null,
      date: dateInput.value,
      level: levelSelect.value,
      linkUrl: linkUrlInput.value.trim() || null,
      linkText: linkTextInput.value.trim() || null,
      pinned: pinnedCb.checked,
      expiresAt: expiresInput.value || null,
      published: publishedCb.checked
    };
    if (id) body.id = id;

    try {
      const res = await fetch(`${API}/updates`, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('Save failed');
      closeModal();
      toast(id ? 'Update saved' : 'Update posted');
      loadUpdates();
    } catch {
      toast('Error saving update', true);
    }
  });

  openModal(formTitle, form);
}

async function deleteUpdate(id) {
  if (!confirm('Delete this update?')) return;
  try {
    await fetch(`${API}/updates?id=${id}`, { method: 'DELETE' });
    toast('Update deleted');
    loadUpdates();
  } catch {
    toast('Error deleting update', true);
  }
}

// =====================================================================
// SPONSORS LIBRARY
// =====================================================================

async function loadSponsors() {
  try {
    const res = await fetch(`${API}/sponsors`);
    sponsors = await res.json();
    renderSponsors();
  } catch {
    document.getElementById('sponsors-list').textContent = 'Failed to load sponsors.';
  }
}

function renderSponsors() {
  const list = document.getElementById('sponsors-list');
  list.replaceChildren();
  if (!sponsors.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No sponsors yet. Add a sponsor here or directly inside any Event.'));
    return;
  }
  for (const sp of sponsors) {
    const badges = [];
    if (sp.is_annual) badges.push(el('span', { className: 'badge badge--green' }, 'Annual Sponsor'));
    if (sp.event_count != null) {
      badges.push(el('span', { className: 'badge badge--navy' }, `${sp.event_count} ${sp.event_count === 1 ? 'Event' : 'Events'}`));
    }

    list.appendChild(
      el('div', { className: 'item-card' },
        sp.logo ? el('img', { className: 'item-card-thumb', src: sp.logo, alt: sp.name }) : null,
        el('div', { className: 'item-card-info' },
          el('div', { className: 'item-card-title' }, sp.name, ...badges),
          sp.summary ? el('p', { style: 'font-size:13px;color:var(--body-text);margin:4px 0 6px;' }, sp.summary) : null,
          sp.url ? el('div', { className: 'item-card-meta' }, el('span', null, sp.url)) : null
        ),
        el('div', { className: 'item-card-actions' },
          el('button', { className: 'btn-secondary', onclick: () => showSponsorForm(sp.id) }, 'Edit'),
          el('button', { className: 'btn-danger', onclick: () => deleteSponsor(sp.id) }, 'Delete')
        )
      )
    );
  }
}

function showSponsorForm(id) {
  const sp = id ? sponsors.find((x) => x.id === id) : null;
  const formTitle = sp ? 'Edit Sponsor' : 'Add Sponsor';

  const nameInput = el('input', { required: true, value: sp?.name || '', placeholder: 'e.g. B&B Cyber Solutions' });
  const urlInput = el('input', { type: 'url', value: sp?.url || '', placeholder: 'https://...' });
  const summaryInput = el('textarea', { placeholder: 'Short company description shown on event cards and sponsorship page' }, sp?.summary || '');
  const logoUpload = buildImageUploadField(sp?.logo || '', 'sponsors', true, true);
  const annualCb = el('input', { type: 'checkbox', checked: Boolean(sp?.is_annual) });
  const showNameCb = el('input', { type: 'checkbox', checked: Boolean(sp?.show_name) });

  const form = el('form', null,
    formGroup('Sponsor Name *', nameInput),
    formGroup('Website URL', urlInput),
    formGroup('Sponsor Logo', logoUpload, 'PNG or SVG with transparent/light background works best.'),
    el('div', { className: 'form-group' },
      el('label', { className: 'form-checkbox' }, showNameCb, 'Show company name next to the logo (for logos without text)')
    ),
    formGroup('Summary', summaryInput),
    el('div', { className: 'form-group' },
      el('label', { className: 'form-checkbox' }, annualCb, 'Annual Chapter Sponsor (also featured on /sponsorship/)')
    ),
    el('div', { className: 'form-actions' },
      el('button', { type: 'button', className: 'btn-secondary', onclick: () => closeModal() }, 'Cancel'),
      el('button', { type: 'submit', className: 'btn-primary' }, sp ? 'Save Sponsor' : 'Add Sponsor')
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      name: nameInput.value.trim(),
      url: urlInput.value.trim() || null,
      summary: summaryInput.value.trim() || null,
      logo: logoUpload.getValue(),
      isAnnual: annualCb.checked,
      showName: showNameCb.checked
    };
    if (id) body.id = id;

    try {
      const res = await fetch(`${API}/sponsors`, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('Save failed');
      closeModal();
      toast(id ? 'Sponsor updated' : 'Sponsor added');
      await Promise.allSettled([loadSponsors(), loadEvents()]);
    } catch {
      toast('Error saving sponsor', true);
    }
  });

  openModal(formTitle, form);
}

async function deleteSponsor(id) {
  if (!confirm('Delete this sponsor and detach it from all events?')) return;
  try {
    await fetch(`${API}/sponsors?id=${id}`, { method: 'DELETE' });
    toast('Sponsor deleted');
    await Promise.allSettled([loadSponsors(), loadEvents()]);
  } catch {
    toast('Error deleting sponsor', true);
  }
}

// =====================================================================
// ALL RESOURCES / STANDALONE PRESENTATIONS
// =====================================================================

async function loadPresentations() {
  try {
    const res = await fetch(`${API}/presentations?all=1`);
    if (!res.ok) throw new Error('Load failed');
    presentations = await res.json();
    renderPresentations();
  } catch {
    document.getElementById('presentations-list').textContent = 'Failed to load presentations.';
  }
}

function renderPresentations() {
  const list = document.getElementById('presentations-list');
  list.replaceChildren();
  if (!presentations.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No presentations yet.'));
    return;
  }
  for (const p of presentations) {
    const linkedEvent = p.event_id ? events.find((e) => e.id === p.event_id) : null;
    const badges = [];
    if (linkedEvent) badges.push(el('span', { className: 'badge badge--green' }, `Linked: ${linkedEvent.title}`));
    else badges.push(el('span', { className: 'badge badge--muted' }, 'Standalone'));
    if (p.slides) badges.push(el('span', { className: 'badge badge--navy' }, 'Slides'));
    if (p.video) badges.push(el('span', { className: 'badge badge--navy' }, 'Video'));

    list.appendChild(
      el('div', { className: 'item-card' },
        el('div', { className: 'item-card-info' },
          el('div', { className: 'item-card-title' }, p.title),
          el('div', { className: 'item-card-meta' },
            p.speaker ? el('span', null, p.speaker) : null,
            el('span', null, p.date),
            el('span', null, p.event)
          ),
          el('div', { className: 'item-card-pills' }, ...badges)
        ),
        el('div', { className: 'item-card-actions' },
          el('button', { className: 'btn-secondary', onclick: () => showPresentationForm(p.id) }, 'Edit'),
          el('button', { className: 'btn-danger', onclick: () => deletePresentation(p.id) }, 'Delete')
        )
      )
    );
  }
}

function showPresentationForm(id) {
  const p = id ? presentations.find((x) => x.id === id) : null;
  const title = p ? 'Edit Presentation / Resource' : 'Add Standalone Resource';

  const titleInput = el('input', { name: 'title', required: true, value: p?.title || '' });
  const speakerInput = el('input', { name: 'speaker', value: p?.speaker || '' });
  const speakerRoleInput = el('input', { name: 'speakerRole', value: p?.speaker_role || '', placeholder: 'e.g. Principal Security Engineer, Acme Corp' });
  const linkedinInput = el('input', { name: 'linkedin', type: 'url', value: p?.linkedin || '' });
  const dateInput = el('input', { name: 'date', type: 'date', required: true, value: p?.date || '' });
  const eventInput = el('input', { name: 'event', required: true, value: p?.event || '' });
  const descInput = el('textarea', { name: 'description' }, p?.description || '');
  const slidesInput = el('input', { name: 'slides', value: p?.slides || '' });
  const videoInput = el('input', { name: 'video', type: 'url', value: p?.video || '' });

  const eventSelect = el('select', null,
    el('option', { value: '' }, 'Standalone (not linked to an event)'),
    ...events.map((ev) => el('option', { value: ev.id, selected: p?.event_id === ev.id }, `${ev.date} · ${ev.title}`))
  );
  eventSelect.addEventListener('change', () => {
    const selected = events.find((ev) => ev.id === eventSelect.value);
    if (selected) {
      dateInput.value = selected.date;
      eventInput.value = selected.title;
    }
  });

  const slidesUpload = el('input', { type: 'file', accept: '.pdf,.pptx,.ppt,.key' });
  slidesUpload.addEventListener('change', async () => {
    const url = await uploadFileRaw(slidesUpload, 'slides');
    if (url) slidesInput.value = url;
  });

  const headshotField = buildImageUploadField(p?.image || '', 'headshots', false);
  const tagsWidget = buildTagsWidget(p?.tags || []);

  const form = el('form', null,
    formGroup('Link to Event (optional)', eventSelect, 'Selecting an event auto-fills Date and Event Name and shows this talk on the event card.'),
    formGroup('Title *', titleInput),
    formRow(
      formGroup('Speaker', speakerInput),
      formGroup('LinkedIn URL', linkedinInput)
    ),
    formGroup('Speaker Title & Company (optional)', speakerRoleInput),
    formRow(
      formGroup('Date *', dateInput),
      formGroup('Event Name *', eventInput)
    ),
    formGroup('Description', descInput),
    formGroup('Slides URL or Upload', slidesInput, 'Paste a Google Slides link or upload a file below'),
    el('div', { className: 'form-group' },
      el('div', { className: 'file-upload-area' }, slidesUpload)
    ),
    formGroup('Video URL', videoInput),
    formGroup('Speaker Headshot', headshotField),
    formGroup('Tags', tagsWidget),
    el('div', { className: 'form-actions' },
      el('button', { type: 'button', className: 'btn-secondary', onclick: () => closeModal() }, 'Cancel'),
      el('button', { type: 'submit', className: 'btn-primary' }, p ? 'Save Changes' : 'Add Resource')
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      title: titleInput.value.trim(),
      speaker: speakerInput.value.trim(),
      speakerRole: speakerRoleInput.value.trim() || null,
      linkedin: linkedinInput.value.trim() || null,
      date: dateInput.value,
      event: eventInput.value.trim(),
      eventId: eventSelect.value || null,
      description: descInput.value.trim() || null,
      slides: slidesInput.value.trim() || null,
      video: videoInput.value.trim() || null,
      image: headshotField.getValue(),
      tags: tagsWidget.getTags()
    };
    if (id) body.id = id;

    try {
      const res = await fetch(`${API}/presentations`, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('Save failed');
      closeModal();
      toast(id ? 'Resource updated' : 'Resource added');
      await Promise.allSettled([loadPresentations(), loadEvents()]);
    } catch {
      toast('Error saving resource', true);
    }
  });

  openModal(title, form);
}

async function deletePresentation(id) {
  if (!confirm('Delete this presentation?')) return;
  try {
    await fetch(`${API}/presentations?id=${id}`, { method: 'DELETE' });
    toast('Presentation deleted');
    await Promise.allSettled([loadPresentations(), loadEvents()]);
  } catch {
    toast('Error deleting presentation', true);
  }
}


// =====================================================================
// EVENT RSVPs ROSTER + CSV / ISC2 CPE EXPORT
// =====================================================================

function downloadCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function showRsvpsModal(ev) {
  const wrap = el('div', null, el('p', { className: 'loading' }, 'Loading RSVPs...'));
  openModal(`RSVPs: ${ev.title}`, wrap, true);

  try {
    const res = await fetch(`${API}/rsvps?event_id=${encodeURIComponent(ev.id)}`);
    if (!res.ok) throw new Error('Load failed');
    const rows = await res.json();

    const memberCount = rows.filter((r) => r.is_member).length;
    const guestCount = rows.length - memberCount;
    const isc2Count = rows.filter((r) => r.isc2_id).length;

    const toolbar = el('div', { className: 'rsvp-toolbar' },
      el('div', { className: 'rsvp-stats' },
        el('span', { className: 'badge badge--green' }, `${rows.length} Total`),
        el('span', { className: 'badge badge--navy' }, `${memberCount} Members`),
        el('span', { className: 'badge badge--muted' }, `${guestCount} Guests`),
        el('span', { className: 'badge badge--navy' }, `${isc2Count} with ISC2 ID`)
      ),
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' },
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          onclick: () => {
            downloadCsv(
              `rsvps-${ev.date}.csv`,
              ['Name', 'Email', 'Chapter Member', 'ISC2 Member ID', 'Notes', 'Submitted At'],
              rows.map((r) => [r.name, r.email, r.is_member ? 'Yes' : 'No', r.isc2_id || '', r.notes || '', r.created_at || ''])
            );
          }
        }, 'Export All CSV'),
        el('button', {
          type: 'button',
          className: 'btn-primary btn-sm',
          onclick: () => {
            const cpeRows = rows.filter((r) => r.isc2_id);
            if (!cpeRows.length) {
              toast('No attendees entered an ISC2 Member ID yet', true);
              return;
            }
            downloadCsv(
              `isc2-cpe-roster-${ev.date}.csv`,
              ['ISC2 Member ID', 'Full Name', 'Email', 'Event', 'Event Date', 'CPE Credits'],
              cpeRows.map((r) => [r.isc2_id, r.name, r.email, ev.title, ev.date, ev.cpe_credits || '4'])
            );
          }
        }, 'Export ISC2 CPE Roster')
      )
    );

    if (!rows.length) {
      wrap.replaceChildren(toolbar, el('p', { className: 'loading', style: 'margin-top:16px;' }, 'No RSVPs for this event yet.'));
      return;
    }

    const tbody = el('tbody');
    rows.forEach((r) => {
      const tr = el('tr', null,
        el('td', null, el('strong', null, r.name)),
        el('td', null, r.email),
        el('td', null, r.is_member ? el('span', { className: 'badge badge--green' }, 'Member') : el('span', { className: 'badge badge--muted' }, 'Guest')),
        el('td', null, r.isc2_id || '-'),
        el('td', null, r.notes || '-'),
        el('td', null,
          el('button', {
            type: 'button',
            className: 'btn-danger btn-sm',
            onclick: async () => {
              if (!confirm(`Remove RSVP for ${r.name}?`)) return;
              await fetch(`${API}/rsvps?id=${encodeURIComponent(r.id)}`, { method: 'DELETE' });
              toast('RSVP removed');
              loadEvents();
              showRsvpsModal(ev);
            }
          }, 'Remove')
        )
      );
      tbody.appendChild(tr);
    });

    const table = el('div', { className: 'admin-table-wrap' },
      el('table', { className: 'admin-table' },
        el('thead', null,
          el('tr', null,
            el('th', null, 'Name'),
            el('th', null, 'Email'),
            el('th', null, 'Type'),
            el('th', null, 'ISC2 ID'),
            el('th', null, 'Notes'),
            el('th', null, '')
          )
        ),
        tbody
      )
    );

    wrap.replaceChildren(toolbar, table);
  } catch {
    wrap.replaceChildren(el('p', { className: 'loading' }, 'Could not load RSVPs.'));
  }
}

// =====================================================================
// 1-CLICK ANNOUNCEMENT DRAFT GENERATOR (LINKEDIN / DISCORD / EMAIL)
// =====================================================================

function showCopyPostModal(ev) {
  const speakersLines = (ev.presentations || [])
    .map((p) => (p.speaker ? `- ${p.speaker}: "${p.title}"` : `- ${p.title}`))
    .join('\n');
  const sponsorNames = (ev.sponsors || []).map((s) => s.name).join(', ');
  const cpeLine = ev.cpe_credits ? ` (${ev.cpe_credits} eligible)` : '';

  const linkedinDraft = [
    `Join the ISC2 Tampa Bay Chapter for ${ev.title}!`,
    ``,
    `Date: ${ev.date} | ${ev.start_time} - ${ev.end_time}${cpeLine}`,
    `Location: ${ev.location}`,
    ev.description ? `\n${ev.description}` : '',
    speakersLines ? `\nFeatured Speakers:\n${speakersLines}` : '',
    sponsorNames ? `\nThank you to our event sponsors: ${sponsorNames}!` : '',
    `\nEveryone is welcome (you do not have to be an ISC2 member to attend).`,
    `RSVP & details: https://isc2chapter-tampabay.org/events/`,
    `\n#ISC2TampaBay #Cybersecurity #InfoSec #TampaBay`
  ].filter(Boolean).join('\n');

  const discordDraft = [
    `**${ev.title}**`,
    `**When:** ${ev.date}, ${ev.start_time} - ${ev.end_time}${cpeLine}`,
    `**Where:** ${ev.location}`,
    ev.parking_info ? `**Logistics:** ${ev.parking_info}` : '',
    speakersLines ? `\n**Speakers:**\n${speakersLines}` : '',
    sponsorNames ? `\n**Sponsors:** ${sponsorNames}` : '',
    `\nRSVP here: <https://isc2chapter-tampabay.org/events/>`
  ].filter(Boolean).join('\n');

  const emailDraft = [
    `Subject: Join Us: ${ev.title} (${ev.date})`,
    ``,
    `Hello Tampa Bay InfoSec Community,`,
    ``,
    `We're excited to invite you to ${ev.title} on ${ev.date} from ${ev.start_time} to ${ev.end_time} at ${ev.location}.`,
    ev.description ? `\n${ev.description}` : '',
    speakersLines ? `\nSession Lineup:\n${speakersLines}` : '',
    sponsorNames ? `\nSpecial thanks to our sponsors: ${sponsorNames}.` : '',
    ev.parking_info ? `\nParking & Arrival: ${ev.parking_info}` : '',
    `\nRSVP online (and optionally include your ISC2 Member ID for CPE reporting): https://isc2chapter-tampabay.org/events/`,
    `\nSee you there,\nISC2 Tampa Bay Chapter`
  ].filter(Boolean).join('\n');

  function makeDraftBox(label, text) {
    return el('div', { className: 'draft-box' },
      el('div', { className: 'draft-box-header' },
        el('strong', null, label),
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          onclick: async () => {
            try {
              await navigator.clipboard.writeText(text);
              toast(`${label} copied to clipboard`);
            } catch {
              toast('Copy failed - please select and copy manually', true);
            }
          }
        }, 'Copy')
      ),
      el('pre', null, text)
    );
  }

  const content = el('div', null,
    makeDraftBox('LinkedIn Post', linkedinDraft),
    makeDraftBox('Discord Announcement', discordDraft),
    makeDraftBox('Email Newsletter Blurb', emailDraft)
  );
  openModal(`Announcement Drafts: ${ev.title}`, content, true);
}

// =====================================================================
// MENTORSHIP QUEUE
// =====================================================================

async function loadMentorship() {
  try {
    const res = await fetch(`${API}/mentorship`);
    if (!res.ok) throw new Error('Load failed');
    mentorshipRequests = await res.json();
    renderMentorship();
  } catch {
    const list = document.getElementById('mentorship-list');
    if (list) list.textContent = 'Failed to load mentorship requests.';
  }
}

function renderMentorship() {
  const list = document.getElementById('mentorship-list');
  if (!list) return;
  list.replaceChildren();
  if (!mentorshipRequests.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No mentorship signups yet via /mentorship/.'));
    return;
  }

  for (const req of mentorshipRequests) {
    const roleLabel = req.role === 'mentor' ? 'Mentor' : req.role === 'mentee' ? 'Mentee' : 'Mentor & Mentee';
    const roleBadge = el('span', { className: req.role === 'mentor' ? 'badge badge--green' : 'badge badge--navy' }, roleLabel);
    const statusSelect = el('select', { style: 'padding:5px 8px;border:1px solid var(--border);border-radius:6px;font-size:12px;' },
      el('option', { value: 'new', selected: req.status === 'new' }, 'New'),
      el('option', { value: 'matched', selected: req.status === 'matched' }, 'Matched'),
      el('option', { value: 'archived', selected: req.status === 'archived' }, 'Archived')
    );
    statusSelect.addEventListener('change', async () => {
      await fetch(`${API}/mentorship`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: req.id, status: statusSelect.value })
      });
      toast('Mentorship status updated');
      loadMentorship();
    });

    list.appendChild(
      el('div', { className: req.status === 'new' ? 'item-card item-card--upcoming' : 'item-card' },
        el('div', { className: 'item-card-info' },
          el('div', { className: 'item-card-title' }, req.name, roleBadge),
          el('div', { className: 'item-card-meta' },
            el('span', null, req.email),
            req.focus_areas ? el('span', null, `Focus: ${req.focus_areas}`) : null,
            req.linkedin ? el('a', { href: req.linkedin, target: '_blank', rel: 'noopener' }, 'LinkedIn ↗') : null
          ),
          req.bio ? el('p', { style: 'font-size:13px;color:var(--body-text);margin-top:8px;' }, req.bio) : null
        ),
        el('div', { className: 'item-card-actions' },
          statusSelect,
          el('button', {
            className: 'btn-danger btn-sm',
            onclick: async () => {
              if (!confirm(`Delete mentorship request from ${req.name}?`)) return;
              await fetch(`${API}/mentorship?id=${encodeURIComponent(req.id)}`, { method: 'DELETE' });
              toast('Request deleted');
              loadMentorship();
            }
          }, 'Delete')
        )
      )
    );
  }
}


// =====================================================================
// VOLUNTEER OPENINGS & APPLICATIONS
// =====================================================================

async function loadVolunteerRoles() {
  try {
    const res = await fetch(`${API}/volunteer-roles?all=1`);
    if (!res.ok) throw new Error('Load failed');
    volunteerRoles = await res.json();
    renderVolunteerRoles();
  } catch {
    const list = document.getElementById('volunteer-roles-list');
    if (list) list.textContent = 'Failed to load volunteer openings.';
  }
}

function renderVolunteerRoles() {
  const list = document.getElementById('volunteer-roles-list');
  if (!list) return;
  list.replaceChildren();
  if (!volunteerRoles.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No volunteer openings posted yet. Click "+ Post Opening" to add one.'));
    return;
  }

  const catLabels = { board: 'Board Opening', event: 'Event Team', committee: 'Committee', general: 'Chapter Role' };

  for (const role of volunteerRoles) {
    const statusBadge = role.status === 'open'
      ? el('span', { className: 'badge badge--green' }, 'Open')
      : role.status === 'paused'
        ? el('span', { className: 'badge badge--amber' }, 'Paused')
        : el('span', { className: 'badge badge--muted' }, 'Filled');

    const badges = [
      statusBadge,
      el('span', { className: 'badge badge--navy' }, catLabels[role.category] || 'Chapter Role'),
      role.commitment ? el('span', { className: 'badge badge--muted' }, role.commitment) : null,
      role.application_count != null
        ? el('span', { className: 'badge badge--navy' }, `${role.application_count} ${role.application_count === 1 ? 'Applicant' : 'Applicants'}`)
        : null
    ].filter(Boolean);

    list.appendChild(
      el('div', { className: role.status === 'open' ? 'item-card item-card--upcoming' : 'item-card' },
        el('div', { className: 'item-card-info' },
          el('div', { className: 'item-card-title' }, role.name, ...badges),
          role.description ? el('p', { style: 'font-size:13px;color:var(--body-text);margin-top:4px;' }, role.description) : null
        ),
        el('div', { className: 'item-card-actions' },
          el('button', { className: 'btn-secondary btn-sm', onclick: () => showVolunteerRoleForm(role.id) }, 'Edit'),
          el('button', { className: 'btn-danger btn-sm', onclick: () => deleteVolunteerRole(role.id) }, 'Delete')
        )
      )
    );
  }
}

function showVolunteerRoleForm(id) {
  const r = id ? volunteerRoles.find((x) => x.id === id) : null;
  const formTitle = r ? `Edit Opening: ${r.name}` : 'Post Volunteer Opening';

  const nameInput = el('input', { required: true, value: r?.name || '', placeholder: 'e.g. Director of Sponsorship, BSides CTF Lead' });
  const catSelect = el('select', null,
    el('option', { value: 'general', selected: r?.category === 'general' }, 'Chapter Role'),
    el('option', { value: 'board', selected: r?.category === 'board' }, 'Board Opening'),
    el('option', { value: 'committee', selected: r?.category === 'committee' || !r }, 'Committee'),
    el('option', { value: 'event', selected: r?.category === 'event' }, 'Event Team')
  );
  const statusSelect = el('select', null,
    el('option', { value: 'open', selected: !r || r.status === 'open' }, 'Open (visible on /volunteer/ & dropdown)'),
    el('option', { value: 'paused', selected: r?.status === 'paused' }, 'Paused (hidden from site)'),
    el('option', { value: 'filled', selected: r?.status === 'filled' }, 'Filled (hidden from site)')
  );
  const commitInput = el('input', { value: r?.commitment || '', placeholder: 'e.g. 2-4 hrs/month or 5 hrs/quarter' });
  const sortInput = el('input', { type: 'text', value: r?.sort_order != null ? String(r.sort_order) : '0', placeholder: '0' });
  const descInput = el('textarea', { placeholder: 'Describe responsibilities, skills needed, and CPE eligibility.' }, r?.description || '');

  const form = el('form', null,
    formGroup('Position / Role Title *', nameInput),
    formRow(
      formGroup('Category', catSelect),
      formGroup('Status', statusSelect)
    ),
    formRow(
      formGroup('Estimated Time Commitment', commitInput),
      formGroup('Display Order', sortInput, 'Lower numbers appear first')
    ),
    formGroup('Role Description', descInput),
    el('div', { className: 'form-actions' },
      el('button', { type: 'button', className: 'btn-secondary', onclick: () => closeModal() }, 'Cancel'),
      el('button', { type: 'submit', className: 'btn-primary' }, r ? 'Save Opening' : 'Post Opening')
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      name: nameInput.value.trim(),
      category: catSelect.value,
      status: statusSelect.value,
      commitment: commitInput.value.trim() || null,
      sortOrder: parseInt(sortInput.value, 10) || 0,
      description: descInput.value.trim() || null
    };
    if (id) body.id = id;

    try {
      const res = await fetch(`${API}/volunteer-roles`, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('Save failed');
      closeModal();
      toast(id ? 'Opening updated' : 'Opening posted');
      loadVolunteerRoles();
    } catch {
      toast('Error saving opening', true);
    }
  });

  openModal(formTitle, form);
}

async function deleteVolunteerRole(id) {
  if (!confirm('Delete this opening? Existing applications will keep the role name in their history.')) return;
  try {
    await fetch(`${API}/volunteer-roles?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    toast('Opening deleted');
    loadVolunteerRoles();
  } catch {
    toast('Error deleting opening', true);
  }
}

async function loadVolunteerApplications() {
  try {
    const res = await fetch(`${API}/volunteer-applications`);
    if (!res.ok) throw new Error('Load failed');
    volunteerApplications = await res.json();
    renderVolunteerApplications();
  } catch {
    const list = document.getElementById('volunteer-apps-list');
    if (list) list.textContent = 'Failed to load volunteer applications.';
  }
}

function renderVolunteerApplications() {
  const list = document.getElementById('volunteer-apps-list');
  if (!list) return;
  list.replaceChildren();
  if (!volunteerApplications.length) {
    list.appendChild(el('p', { className: 'loading' }, 'No volunteer applications submitted yet via /volunteer/.'));
    return;
  }

  for (const app of volunteerApplications) {
    const statusSelect = el('select', { style: 'padding:5px 8px;border:1px solid var(--border);border-radius:6px;font-size:12px;' },
      el('option', { value: 'new', selected: app.status === 'new' }, 'New'),
      el('option', { value: 'contacted', selected: app.status === 'contacted' }, 'Contacted'),
      el('option', { value: 'accepted', selected: app.status === 'accepted' }, 'Accepted'),
      el('option', { value: 'archived', selected: app.status === 'archived' }, 'Archived')
    );
    statusSelect.addEventListener('change', async () => {
      await fetch(`${API}/volunteer-applications`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: app.id, status: statusSelect.value })
      });
      toast('Application status updated');
      loadVolunteerApplications();
    });

    list.appendChild(
      el('div', { className: app.status === 'new' ? 'item-card item-card--upcoming' : 'item-card' },
        el('div', { className: 'item-card-info' },
          el('div', { className: 'item-card-title' },
            app.name,
            el('span', { className: 'badge badge--green' }, app.role_name)
          ),
          el('div', { className: 'item-card-meta' },
            el('span', null, app.email),
            app.availability ? el('span', null, `Availability: ${app.availability}`) : null,
            app.linkedin ? el('a', { href: app.linkedin, target: '_blank', rel: 'noopener' }, 'LinkedIn ↗') : null
          ),
          app.notes ? el('p', { style: 'font-size:13px;color:var(--body-text);margin-top:8px;' }, app.notes) : null
        ),
        el('div', { className: 'item-card-actions' },
          statusSelect,
          el('button', {
            className: 'btn-danger btn-sm',
            onclick: async () => {
              if (!confirm(`Delete application from ${app.name}?`)) return;
              await fetch(`${API}/volunteer-applications?id=${encodeURIComponent(app.id)}`, { method: 'DELETE' });
              toast('Application deleted');
              await Promise.allSettled([loadVolunteerApplications(), loadVolunteerRoles()]);
            }
          }, 'Delete')
        )
      )
    );
  }
}
