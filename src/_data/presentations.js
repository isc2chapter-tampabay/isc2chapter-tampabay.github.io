const { loadBuildContent } = require('../../lib/build-content.cjs');

module.exports = () => loadBuildContent('presentations', 'presentations.json');
