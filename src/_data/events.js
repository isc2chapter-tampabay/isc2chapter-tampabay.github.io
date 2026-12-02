// Fetch enriched events (with speakers/resources & sponsors) from D1 API at build time
// Falls back to static JSON if API is unavailable
const fs = require('fs');
const path = require('path');

module.exports = async function () {
  const apiUrl = process.env.API_URL;

  if (apiUrl) {
    try {
      const res = await fetch(`${apiUrl}/api/events`);
      if (res.ok) {
        const events = await res.json();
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
    } catch (err) {
      console.warn('Failed to fetch events from API, falling back to JSON:', err.message);
    }
  }

  const jsonPath = path.join(__dirname, '..', '_fallbacks', 'events.json');
  if (fs.existsSync(jsonPath)) {
    const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    return raw.map((e) => ({
      ...e,
      presentations: Array.isArray(e.presentations) ? e.presentations : [],
      sponsors: Array.isArray(e.sponsors) ? e.sponsors : []
    }));
  }

  return [];
};
