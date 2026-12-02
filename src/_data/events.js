// Fetch enriched events from the API, or local fixtures for offline development.
const { loadBuildContent } = require('../../lib/build-content.cjs');

module.exports = async function () {
  const events = await loadBuildContent('events', 'events.json');
  if (process.env.API_URL) {
    return events.map((e) => ({
      id: e.id || null,
      title: e.title,
      date: e.date,
      endDate: e.end_date || e.endDate || null,
      startTime: e.start_time || e.startTime,
      endTime: e.end_time || e.endTime,
      location: e.location,
      type: e.type,
      description: e.description || null,
      url: e.url || null,
      image: e.image || null,
      cpeCredits: e.cpe_credits || e.cpeCredits || null,
      parkingInfo: e.parking_info || e.parkingInfo || null,
      rsvpEnabled: e.rsvp_enabled !== 0 && e.rsvpEnabled !== false,
      isExternal: Boolean(e.is_external || e.isExternal),
      hostOrg: e.host_org || e.hostOrg || null,
      cost: e.cost || null,
      membersOnly: Boolean(e.members_only || e.membersOnly),
      showOnHome: Boolean(e.show_on_home || e.showOnHome),
      food: e.food || null,
      registerUrl: e.register_url || e.registerUrl || null,
      presentations: Array.isArray(e.presentations) ? e.presentations : [],
      sponsors: Array.isArray(e.sponsors) ? e.sponsors : []
    }));
  }
  return events.map((e) => ({
    ...e,
    presentations: Array.isArray(e.presentations) ? e.presentations : [],
    sponsors: Array.isArray(e.sponsors) ? e.sponsors : []
  }));
};
