/**
 * res.notFound(): no route, page or file matched. Under /api a JSON 404 like the kit API's other errors; elsewhere the
 * themed "This page could not be found" page.
 */
module.exports = function notFound() {
  const req = this.req;
  const res = this.res;
  if (req.path.startsWith('/api/') || req.path === '/api') {
    return res.status(404).set('Cache-Control', 'no-store').json({ error: 'not_found', message: 'No such kit API route.' });
  }
  return res.page('404', { title: 'Not found', status: 404 });
};
