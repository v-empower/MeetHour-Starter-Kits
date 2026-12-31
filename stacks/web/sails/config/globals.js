/**
 * Globals: only `sails`. The kit's code requires what it uses (api/lib/*.js); there are no models (the store is
 * api/lib/store.js).
 */
module.exports.globals = {
  _: false,
  async: false,
  models: false,
  sails: true,
};
