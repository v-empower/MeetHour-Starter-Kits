/**
 * Bootstrap: runs once before the server starts. Answers are marked no-store, so no ETags; and the theme catalog must
 * be there (kits come with it in kit/catalog.json).
 */
const { catalog } = require('../api/lib/kit');

module.exports.bootstrap = async function bootstrap() {
  sails.hooks.http.app.set('etag', false);
  catalog();
};
