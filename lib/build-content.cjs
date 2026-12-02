const fs = require('node:fs');
const path = require('node:path');

// Offline development uses fixtures. Configured API builds must not publish
// fallback content when the live source is unavailable or malformed.
async function loadBuildContent(endpoint, fallbackFilename) {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) {
    const filename = path.join(__dirname, '..', 'src', '_fallbacks', fallbackFilename);
    return fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : [];
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('API content request timeout')), 15000);
  try {
    const response = await fetch(`${apiUrl.replace(/\/$/, '')}/api/${endpoint}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Expected a JSON array');
    return data;
  } catch (error) {
    throw new Error(`Could not load ${endpoint} for API build: ${error.message}`, { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { loadBuildContent };
