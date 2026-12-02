// ISC2 Tampa Bay - Theme Switcher, Live Countdown, Interactive Agenda,
// Quick Jump Command Palette (Cmd+K / Ctrl+K), and Chapter Terminal Easter Egg

(function () {
  var toastTimer = null;

  function showToast(msg) {
    var toast = document.getElementById('site-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('is-visible');
      setTimeout(function () { toast.hidden = true; }, 220);
    }, 2400);
  }
  window.__showToast = showToast;

  // ── 1. Light / Dark Mode Switcher ──
  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme, persist, announce) {
    var next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    if (persist) {
      try { localStorage.setItem('isc2-theme', next); } catch (e) { /* ignore */ }
    }
    document.querySelectorAll('.js-theme-toggle').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(next === 'dark'));
      btn.setAttribute('aria-label', next === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('title', next === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    });
    if (announce) {
      showToast(next === 'dark' ? 'Dark mode enabled' : 'Light mode enabled');
    }
  }

  function toggleTheme() {
    applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true, true);
  }

  function initThemeToggle() {
    applyTheme(getTheme(), false, false);
    document.addEventListener('click', function (e) {
      if (e.target.closest('.js-theme-toggle')) {
        toggleTheme();
      }
    });
  }

  // ── 2. Subtle Reading Scroll Progress Bar ──
  function initScrollProgress() {
    var bar = document.getElementById('scroll-progress');
    if (!bar) return;
    var ticking = false;
    function update() {
      ticking = false;
      var docH = document.documentElement.scrollHeight - window.innerHeight;
      var pct = docH > 0 ? Math.min(100, Math.max(0, (window.scrollY / docH) * 100)) : 0;
      bar.style.width = pct.toFixed(2) + '%';
    }
    window.addEventListener('scroll', function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }

  // ── 3. Live Next-Meeting T-Minus Countdown ──
  var countdownInterval = null;

  function parseEventStart(dateStr, timeStr) {
    if (!dateStr) return null;
    var parts = dateStr.split('-').map(Number);
    if (parts.length !== 3) return null;
    var hours = 10;
    var mins = 0;
    var m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m) {
      hours = parseInt(m[1], 10);
      mins = parseInt(m[2], 10);
      var mer = m[3].toUpperCase();
      if (mer === 'PM' && hours !== 12) hours += 12;
      if (mer === 'AM' && hours === 12) hours = 0;
    }
    return new Date(parts[0], parts[1] - 1, parts[2], hours, mins, 0);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function updateCountdowns() {
    var nodes = document.querySelectorAll('.js-event-countdown');
    if (!nodes.length) return;
    var now = Date.now();
    nodes.forEach(function (node) {
      var target = parseEventStart(node.dataset.date, node.dataset.startTime);
      var labelEl = node.querySelector('.mag-countdown-label');
      var valEl = node.querySelector('.mag-countdown-value');
      if (!target || !valEl) return;
      var diff = target.getTime() - now;
      if (diff <= 0) {
        var hoursSince = Math.abs(diff) / 3600000;
        if (hoursSince < 6) {
          if (labelEl) labelEl.textContent = 'STATUS';
          valEl.textContent = 'IN PROGRESS TODAY';
        } else {
          if (labelEl) labelEl.textContent = 'STATUS';
          valEl.textContent = 'EVENT DAY';
        }
        return;
      }
      var totalSec = Math.floor(diff / 1000);
      var days = Math.floor(totalSec / 86400);
      var hrs = Math.floor((totalSec % 86400) / 3600);
      var mins = Math.floor((totalSec % 3600) / 60);
      var secs = totalSec % 60;
      if (labelEl) labelEl.textContent = 'T-MINUS';
      valEl.textContent = pad2(days) + 'D : ' + pad2(hrs) + 'H : ' + pad2(mins) + 'M : ' + pad2(secs) + 'S';
    });
  }

  function initCountdowns() {
    if (countdownInterval) clearInterval(countdownInterval);
    updateCountdowns();
    if (document.querySelectorAll('.js-event-countdown').length) {
      countdownInterval = setInterval(updateCountdowns, 1000);
    }
  }
  window.__refreshCountdowns = initCountdowns;

  // ── 4. Interactive Typical Quarterly Meeting Timeline ──
  function initInteractiveSchedule() {
    var wrap = document.getElementById('interactive-schedule');
    if (!wrap) return;
    var steps = wrap.querySelectorAll('.schedule-step[data-tip-title]');
    var tagEl = document.getElementById('schedule-tip-tag');
    var titleEl = document.getElementById('schedule-tip-title');
    var bodyEl = document.getElementById('schedule-tip-body');
    if (!steps.length || !titleEl || !bodyEl) return;

    function selectStep(btn) {
      steps.forEach(function (s) {
        s.classList.remove('is-active');
        s.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-selected', 'true');
      if (tagEl) tagEl.textContent = btn.dataset.tipTag || '';
      titleEl.textContent = btn.dataset.tipTitle || '';
      bodyEl.textContent = btn.dataset.tipBody || '';
    }

    steps.forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectStep(btn);
      });
    });
  }

  // ── 5. Quick Jump Command Palette (Cmd+K / Ctrl+K) ──
  var BASE_COMMANDS = [
    { group: 'Navigate', label: 'Home', meta: '/', keywords: 'home start index', url: '/' },
    { group: 'Navigate', label: 'Chapter Events', meta: '/events/', keywords: 'events meetings calendar rsvp', url: '/events/' },
    { group: 'Navigate', label: 'Community Calendar', meta: '/events/community/', keywords: 'community calendar meetups conferences other groups external', url: '/events/community/' },
    { group: 'Navigate', label: 'News & Updates', meta: '/updates/', keywords: 'news updates announcements dispatch', url: '/updates/' },
    { group: 'Navigate', label: 'Past Talks & Slides', meta: '/resources/', keywords: 'slides decks talks presentations recordings', url: '/resources/' },
    { group: 'Navigate', label: 'CPE Credit Guide', meta: '/cpe/', keywords: 'cpe credits group a cissp sscp cc', url: '/cpe/' },
    { group: 'Navigate', label: 'Volunteer & Open Roles', meta: '/volunteer/', keywords: 'volunteer roles board committee help apply', url: '/volunteer/' },
    { group: 'Navigate', label: 'Speak at a Meeting (CFP)', meta: '/cfp/', keywords: 'cfp speak talk proposal sessionize', url: '/cfp/' },
    { group: 'Navigate', label: 'Sponsor the Chapter', meta: '/sponsorship/', keywords: 'sponsor sponsorship partner nonprofit', url: '/sponsorship/' },
    { group: 'Navigate', label: 'Become a Member ($20/yr)', meta: '/membership/', keywords: 'member join membership dues stripe', url: '/membership/' },
    { group: 'Navigate', label: 'Study Groups (Waitlist)', meta: '/study-groups/', keywords: 'study group cissp cert exam waitlist', url: '/study-groups/' },
    { group: 'Navigate', label: 'Mentorship (Waitlist)', meta: '/mentorship/', keywords: 'mentor mentee mentorship career waitlist', url: '/mentorship/' },
    { group: 'Navigate', label: 'About & Leadership', meta: '/about/', keywords: 'about board officers leadership history', url: '/about/' },
    { group: 'Actions', label: 'Toggle Light / Dark Mode', meta: 'Theme', keywords: 'dark light theme mode switcher', action: 'toggle-theme' },
    { group: 'Actions', label: 'Subscribe to Calendar (.ics)', meta: '/api/calendar.ics', keywords: 'ics calendar subscribe sync', url: '/api/calendar.ics' },
    { group: 'Actions', label: 'Join Chapter Discord', meta: 'External', keywords: 'discord chat community', url: 'https://discord.com/invite/kr6ZMTv8tg', external: true },
    { group: 'Actions', label: 'Follow on LinkedIn', meta: 'External', keywords: 'linkedin social updates', url: 'https://www.linkedin.com/company/isc2-tampa-bay-chapter/', external: true },
    { group: 'Actions', label: 'BSides Tampa Conference', meta: 'bsidestampa.net', keywords: 'bsides conference ctf villages april 2027', url: 'https://bsidestampa.net', external: true },
    { group: 'Tools', label: 'Open Chapter Terminal (>_)', meta: 'CLI', keywords: 'terminal cli bash zsh whoami nmap sudo hack easter egg', action: 'open-cli' }
  ];

  var dynamicPaletteItems = [];
  var paletteLoaded = false;

  function loadPaletteDynamicData() {
    if (paletteLoaded) return Promise.resolve();
    paletteLoaded = true;
    return Promise.all([
      fetch('/api/presentations').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }),
      fetch('/api/events').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
    ]).then(function (results) {
      var talks = results[0] || [];
      var events = results[1] || [];
      var items = [];
      events.slice(0, 6).forEach(function (ev) {
        if (!ev || !ev.title) return;
        items.push({
          group: 'Events',
          label: ev.title,
          meta: ev.date || 'Event',
          keywords: [ev.title, ev.location, ev.host_org, ev.date].filter(Boolean).join(' ').toLowerCase(),
          url: ev.is_external ? (ev.url || '/events/community/') : '/events/',
          external: Boolean(ev.is_external && ev.url)
        });
      });
      talks.slice(0, 20).forEach(function (t) {
        if (!t || !t.title) return;
        items.push({
          group: 'Past Talks',
          label: t.title + (t.speaker ? ' (' + t.speaker + ')' : ''),
          meta: t.slides ? 'Slides' : 'Talk',
          keywords: [t.title, t.speaker, t.event, (t.tags || []).join(' ')].filter(Boolean).join(' ').toLowerCase(),
          url: t.slides || '/resources/',
          external: Boolean(t.slides && t.slides.indexOf('http') === 0)
        });
      });
      dynamicPaletteItems = items;
    });
  }

  function initCommandPalette() {
    var overlay = document.getElementById('cmd-palette-overlay');
    var input = document.getElementById('cmd-input');
    var resultsEl = document.getElementById('cmd-results');
    if (!overlay || !input || !resultsEl) return;

    var activeIdx = 0;
    var currentList = [];

    function close() {
      window.SiteDialogs.close(overlay);
      input.value = '';
    }

    function execute(item) {
      if (!item) return;
      close();
      if (item.action === 'toggle-theme') {
        toggleTheme();
        return;
      }
      if (item.action === 'open-cli') {
        openCli(item.cliCmd || null);
        return;
      }
      if (item.url) {
        if (item.external) {
          window.open(item.url, '_blank', 'noopener');
        } else {
          window.location.href = item.url;
        }
      }
    }

    function render(query) {
      var q = String(query || '').trim().toLowerCase();
      var all = BASE_COMMANDS.concat(dynamicPaletteItems);

      var cliMatch = null;
      if (q && /^(whoami|nmap|sudo|uptime|help|bsides|cpe|next|clear)$/.test(q)) {
        cliMatch = {
          group: 'Terminal Command',
          label: '$ ' + q,
          meta: 'Run in CLI',
          action: 'open-cli',
          cliCmd: q
        };
      }

      var filtered = q
        ? all.filter(function (item) {
            var hay = (item.label + ' ' + item.meta + ' ' + (item.keywords || '')).toLowerCase();
            return hay.indexOf(q) !== -1;
          })
        : BASE_COMMANDS.slice(0, 10);

      if (cliMatch) filtered.unshift(cliMatch);
      currentList = filtered.slice(0, 12);
      if (activeIdx >= currentList.length) activeIdx = 0;

      resultsEl.replaceChildren();
      if (!currentList.length) {
        var empty = document.createElement('div');
        empty.className = 'cmd-empty';
        empty.textContent = 'No matches for "' + query + '". Try "events", "cpe", "slides", or "whoami".';
        resultsEl.appendChild(empty);
        return;
      }

      var lastGroup = '';
      currentList.forEach(function (item, idx) {
        if (item.group !== lastGroup) {
          lastGroup = item.group;
          var gl = document.createElement('div');
          gl.className = 'cmd-group-label';
          gl.textContent = item.group;
          resultsEl.appendChild(gl);
        }
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = idx === activeIdx ? 'cmd-item is-active' : 'cmd-item';
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(idx === activeIdx));

        var lbl = document.createElement('span');
        lbl.className = 'cmd-item-label';
        lbl.textContent = item.label;

        var meta = document.createElement('span');
        meta.className = 'cmd-item-meta';
        meta.textContent = item.meta || '';

        btn.appendChild(lbl);
        btn.appendChild(meta);
        btn.addEventListener('mouseenter', function () {
          activeIdx = idx;
          updateActiveRow();
        });
        btn.addEventListener('click', function () {
          execute(item);
        });
        resultsEl.appendChild(btn);
      });
    }

    function updateActiveRow() {
      var rows = resultsEl.querySelectorAll('.cmd-item');
      rows.forEach(function (row, idx) {
        row.classList.toggle('is-active', idx === activeIdx);
        row.setAttribute('aria-selected', String(idx === activeIdx));
      });
    }

    function open() {
      activeIdx = 0;
      input.value = '';
      render('');
      window.SiteDialogs.open(overlay, { initialFocus: input });
      loadPaletteDynamicData().then(function () {
        if (!overlay.hidden && input.value.trim()) render(input.value);
      });
    }

    document.addEventListener('click', function (e) {
      if (e.target.closest('.js-open-cmd')) {
        e.preventDefault();
        open();
      }
    });

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });

    input.addEventListener('input', function () {
      activeIdx = 0;
      render(input.value);
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentList.length) {
          activeIdx = (activeIdx + 1) % currentList.length;
          updateActiveRow();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentList.length) {
          activeIdx = (activeIdx - 1 + currentList.length) % currentList.length;
          updateActiveRow();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        execute(currentList[activeIdx]);
      }
    });

    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (overlay.hidden) open(); else close();
        return;
      }
      if (e.key === '/' && overlay.hidden) {
        var tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !document.activeElement.isContentEditable) {
          var cliOverlay = document.getElementById('cli-overlay');
          if (cliOverlay && !cliOverlay.hidden) return;
          e.preventDefault();
          open();
        }
      }
    });
  }

  // ── 6. Interactive Chapter CLI Terminal Easter Egg ──
  var cliInitialized = false;

  function appendCliLine(outputEl, text, cls) {
    var line = document.createElement('div');
    line.className = 'cli-line' + (cls ? ' ' + cls : '');
    line.textContent = text;
    outputEl.appendChild(line);
    outputEl.scrollTop = outputEl.scrollHeight;
  }

  function runCliCommand(raw, outputEl, closeFn) {
    var cmd = String(raw || '').trim();
    if (!cmd) return;
    appendCliLine(outputEl, 'guest@tampabay:~$ ' + cmd, 'cli-line--prompt');
    var lower = cmd.toLowerCase();

    if (lower === 'help' || lower === '?') {
      appendCliLine(outputEl, 'Available commands:', 'cli-line--accent');
      appendCliLine(outputEl, '  whoami    Inspect your honorary chapter credentials');
      appendCliLine(outputEl, '  next      Check the next scheduled chapter meeting');
      appendCliLine(outputEl, '  cpe       How quarterly meetings earn Group A CPEs');
      appendCliLine(outputEl, '  bsides    BSides Tampa 2027 mission briefing');
      appendCliLine(outputEl, '  uptime    Chapter stats & 501(c)(3) status');
      appendCliLine(outputEl, '  nmap      Run a friendly service scan on Tampa Bay');
      appendCliLine(outputEl, '  theme     Toggle Light / Dark mode');
      appendCliLine(outputEl, '  events    Jump to /events/    |  slides   Jump to /resources/');
      appendCliLine(outputEl, '  discord   Join chapter Discord|  clear    Clear output');
      return;
    }

    if (lower === 'whoami') {
      appendCliLine(outputEl, 'uid=1337(guest) gid=501c3(tampabay-infosec) groups=practitioners,learners,builders', 'cli-line--green');
      appendCliLine(outputEl, 'Access: Quarterly meetings are free and open to everyone (no ISC2 ID required).');
      appendCliLine(outputEl, 'Perks:  Complimentary breakfast & lunch, 2 practitioner talks, zero vendor fluff.');
      return;
    }

    if (lower === 'uptime' || lower === 'about') {
      appendCliLine(outputEl, 'ISC2 Tampa Bay Chapter | Est. 2011 | 1st ISC2 Chapter Ever Created', 'cli-line--green');
      appendCliLine(outputEl, 'Members: 300+ active practitioners | Tax Status: 501(c)(3) Nonprofit');
      appendCliLine(outputEl, 'Annual Dues: $20/yr | Official host of BSides Tampa');
      return;
    }

    if (lower === 'cpe') {
      appendCliLine(outputEl, 'Group A CPE Credits:', 'cli-line--accent');
      appendCliLine(outputEl, '  Quarterly meetings typically qualify for 4 Group A CPEs.');
      appendCliLine(outputEl, '  Include your ISC2 ID when RSVPing or signing in and we submit them for you.');
      appendCliLine(outputEl, '  Full details: /cpe/');
      return;
    }

    if (lower === 'bsides') {
      appendCliLine(outputEl, 'BSides Tampa 2027 (14th Annual Conference)', 'cli-line--green');
      appendCliLine(outputEl, '  Date:  Saturday, April 17, 2027');
      appendCliLine(outputEl, '  Scope: Talks, hands-on workshops, CTF, and security villages');
      appendCliLine(outputEl, '  URL:   https://bsidestampa.net');
      return;
    }

    if (lower === 'next') {
      var titleEl = document.querySelector('.mag-title');
      var metaEl = document.querySelector('.mag-meta-chip');
      if (titleEl && document.getElementById('next-event')) {
        appendCliLine(outputEl, 'Next Chapter Event: ' + titleEl.textContent.trim(), 'cli-line--green');
        if (metaEl) appendCliLine(outputEl, 'Schedule: ' + metaEl.textContent.trim());
        appendCliLine(outputEl, 'Use the RSVP button on the page or type "events" to open /events/.');
      } else {
        appendCliLine(outputEl, 'Querying /api/events ...', 'cli-line--muted');
        fetch('/api/events')
          .then(function (r) { return r.ok ? r.json() : []; })
          .then(function (list) {
            var today = new Date().toISOString().slice(0, 10);
            var up = (list || []).filter(function (e) { return e.date >= today && !e.is_external; }).sort(function (a, b) { return a.date.localeCompare(b.date); })[0];
            if (up) {
              appendCliLine(outputEl, 'Next: ' + up.title + ' (' + up.date + ', ' + up.start_time + ' - ' + up.end_time + ')', 'cli-line--green');
              appendCliLine(outputEl, 'Location: ' + up.location);
            } else {
              appendCliLine(outputEl, 'Next meeting date coming soon! Check /events/ or LinkedIn.');
            }
          })
          .catch(function () {
            appendCliLine(outputEl, 'Check /events/ for the full upcoming schedule.');
          });
      }
      return;
    }

    if (lower.indexOf('nmap') === 0) {
      appendCliLine(outputEl, 'Starting Nmap (friendly-chapter-edition) on isc2chapter-tampabay.org', 'cli-line--muted');
      appendCliLine(outputEl, 'PORT      STATE  SERVICE');
      appendCliLine(outputEl, '443/tcp   open   https (Cloudflare Pages + D1)', 'cli-line--green');
      appendCliLine(outputEl, '1337/tcp  open   hallway-track-networking', 'cli-line--green');
      appendCliLine(outputEl, '2027/tcp  open   bsides-tampa-ctf', 'cli-line--green');
      appendCliLine(outputEl, '8080/tcp  open   complimentary-breakfast-and-lunch', 'cli-line--green');
      appendCliLine(outputEl, 'Host is up (0.004s latency). 100% welcoming to newcomers.');
      return;
    }

    if (lower.indexOf('sudo') === 0) {
      appendCliLine(outputEl, 'guest is not in the sudoers file. This incident will be reported to the Board.', 'cli-line--amber');
      appendCliLine(outputEl, '(Just kidding - want real chapter permissions? Apply at /volunteer/!)');
      return;
    }

    if (lower === 'theme') {
      toggleTheme();
      appendCliLine(outputEl, 'Switched theme to: ' + getTheme(), 'cli-line--green');
      return;
    }

    if (lower === 'events') { window.location.href = '/events/'; return; }
    if (lower === 'slides' || lower === 'resources') { window.location.href = '/resources/'; return; }
    if (lower === 'updates' || lower === 'news') { window.location.href = '/updates/'; return; }
    if (lower === 'volunteer') { window.location.href = '/volunteer/'; return; }
    if (lower === 'discord') { window.open('https://discord.com/invite/kr6ZMTv8tg', '_blank', 'noopener'); appendCliLine(outputEl, 'Opening Discord invite...', 'cli-line--green'); return; }
    if (lower === 'clear') { outputEl.replaceChildren(); return; }
    if (lower === 'exit' || lower === 'quit') { closeFn(); return; }

    appendCliLine(outputEl, 'zsh: command not found: ' + cmd + ' (type "help" for available commands)', 'cli-line--amber');
  }

  function openCli(initialCmd) {
    var overlay = document.getElementById('cli-overlay');
    var output = document.getElementById('cli-output');
    var input = document.getElementById('cli-input');
    if (!overlay || !output || !input) return;

    if (!cliInitialized) {
      cliInitialized = true;
      appendCliLine(output, 'ISC2 Tampa Bay Chapter Shell v2026.12 (Est. 2011)', 'cli-line--green');
      appendCliLine(output, 'Type "help" to explore commands, or "exit" / ESC to close.', 'cli-line--muted');
    }

    window.SiteDialogs.open(overlay, { initialFocus: input });
    if (initialCmd) {
      runCliCommand(initialCmd, output, function () { window.SiteDialogs.close(overlay); });
    }
  }

  function initCli() {
    var overlay = document.getElementById('cli-overlay');
    var form = document.getElementById('cli-form');
    var input = document.getElementById('cli-input');
    var output = document.getElementById('cli-output');
    var closeBtn = document.getElementById('cli-close-btn');
    if (!overlay || !form || !input || !output) return;

    function close() {
      window.SiteDialogs.close(overlay);
    }

    document.addEventListener('click', function (e) {
      if (e.target.closest('.js-open-cli')) {
        e.preventDefault();
        openCli();
      }
    });

    if (closeBtn) closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = input.value;
      input.value = '';
      runCliCommand(val, output, close);
    });


    // Konami Code easter egg -> opens Chapter CLI with nmap!
    var seq = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
    var pos = 0;
    document.addEventListener('keydown', function (e) {
      var expected = seq[pos];
      if (e.key === expected || e.key.toLowerCase() === expected) {
        pos += 1;
        if (pos === seq.length) {
          pos = 0;
          openCli('nmap');
        }
      } else {
        pos = 0;
      }
    });
  }

  function initScrollAnimations() {
    if (typeof IntersectionObserver !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let observer;
    function revealAll() {
      document.querySelectorAll('.scroll-pending').forEach(node => node.classList.remove('scroll-pending'));
      if (observer) observer.disconnect();
      window.__scrollObserver = null;
    }
    // Arm the fallback before any content is hidden, including observer setup failures.
    setTimeout(revealAll, 800);
    try {
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.01, rootMargin: '0px 0px 260px 0px' });
      document.querySelectorAll('.animate-on-scroll').forEach(node => {
        observer.observe(node);
        node.classList.add('scroll-pending');
      });
      window.__scrollObserver = observer;
    } catch (error) {
      revealAll();
    }
  }

  function boot() {
    initScrollAnimations();
    initThemeToggle();
    initScrollProgress();
    initCountdowns();
    initInteractiveSchedule();
    initCommandPalette();
    initCli();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
