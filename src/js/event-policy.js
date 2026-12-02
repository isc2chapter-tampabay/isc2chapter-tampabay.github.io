(function (root, factory) {
  const policy = factory();
  if (typeof module === 'object' && module.exports) module.exports = policy;
  else root.SiteEventPolicy = policy;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }
  function registration(event, now) {
    const conference = event.type === 'community' && !(event.is_external || event.isExternal);
    const external = Boolean(event.is_external || event.isExternal);
    const register = event.register_url || event.registerUrl;
    const url = safeUrl(register) || safeUrl(event.url) || (conference && /^BSides Tampa\b/i.test(event.title || '') ? 'https://bsidestampa.net/' : null);
    if (conference || external || register) {
      return {
        kind: url ? 'external' : 'closed', url,
        label: conference ? 'Conference Registration & Details' : 'Register with Organizer',
        note: conference ? 'Register with the conference organizer. A chapter RSVP is not a conference ticket.' : 'Registration is handled by the event organizer.'
      };
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now || new Date());
    const end = event.end_date || event.endDate || event.date;
    const closed = event.rsvp_enabled === 0 || event.rsvpEnabled === false || (end && end < today);
    return { kind: closed ? 'closed' : 'rsvp', url, label: closed ? 'Event Details' : 'RSVP Now', note: '' };
  }
  return { registration, safeUrl };
});
