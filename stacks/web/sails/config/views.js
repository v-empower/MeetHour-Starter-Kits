/**
 * Views: EJS pages in views/pages inside views/layouts/layout.ejs. <%= %> escapes like React does (&#x27; and
 * &quot;), so page text matches the kit's other web stacks byte for byte.
 */
const { escapeHtml } = require('../api/lib/pages');

module.exports.views = {
  extension: 'ejs',
  layout: 'layouts/layout',
  locals: { escape: escapeHtml },
};
