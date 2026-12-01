// Fetch active updates & critical announcements from D1 API at build time
const fs = require('fs');
const path = require('path');

module.exports = async function () {
  const apiUrl = process.env.API_URL;

  if (apiUrl) {
    try {
      const res = await fetch(`${apiUrl}/api/updates`);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Failed to fetch updates from API, falling back to JSON:', err.message);
    }
  }

  const jsonPath = path.join(__dirname, '..', '_fallbacks', 'updates.json');
  if (fs.existsSync(jsonPath)) {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  }

  return [];
};
