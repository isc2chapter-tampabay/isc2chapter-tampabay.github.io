// Fetch sponsors library from D1 API at build time
const fs = require('fs');
const path = require('path');

module.exports = async function () {
  const apiUrl = process.env.API_URL;

  if (apiUrl) {
    try {
      const res = await fetch(`${apiUrl}/api/sponsors`);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Failed to fetch sponsors from API, falling back to JSON:', err.message);
    }
  }

  const jsonPath = path.join(__dirname, '..', '_fallbacks', 'sponsors.json');
  if (fs.existsSync(jsonPath)) {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  }

  return [];
};
