const { loadBuildContent } = require('../../lib/build-content.cjs');

module.exports = () => loadBuildContent('updates', 'updates.json');
