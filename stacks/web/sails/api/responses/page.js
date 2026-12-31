/**
 * res.page(view, locals): render a page inside the frame (views/layouts/layout.ejs) with the theme, the use case and
 * the frame's helpers. locals.title (the tab title before the app name), locals.page (the #kit-data JSON for
 * assets/js/*.js), locals.pageScripts (scripts after js/kit.js), locals.status (200).
 */
const { frame } = require('../lib/pages');
const { theme, useCase } = require('../lib/kit');

module.exports = function page(/** @type {string} */ view, /** @type {Record<string, any>} */ locals = {}) {
  const res = this.res;
  const { status = 200, ...rest } = locals;
  res.status(status).set('Cache-Control', 'no-store');
  return res.view(view, { ...frame(), theme: theme(), useCase: useCase(), title: '', page: null, pageScripts: [], shop: null, ...rest });
};
