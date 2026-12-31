/**
 * res.serverError(err): something went wrong outside the kit API's own error answers (a view that failed to render,
 * an unexpected error). Logged here; the visitor gets a plain sentence, never the error.
 */
module.exports = function serverError(/** @type {unknown} */ err) {
  const req = this.req;
  const res = this.res;
  if (err !== undefined) req._sails.log.error(err);
  res.status(500).set('Cache-Control', 'no-store');
  if (req.path.startsWith('/api/')) return res.json({ error: 'server', message: 'Something went wrong. Please try again.' });
  return res.type('text').send('Something went wrong. Please try again.');
};
