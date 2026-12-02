const { loadBuildContent } = require('../../lib/build-content.cjs');

module.exports = () => loadBuildContent('sponsors', 'sponsors.json');
