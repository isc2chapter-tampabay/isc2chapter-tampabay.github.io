const { loadBuildContent } = require('../../lib/build-content.cjs');

module.exports = () => loadBuildContent('volunteer-roles', 'volunteerRoles.json');
