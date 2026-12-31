/**
 * HTTP: the middleware every request goes through. Bodies are read as raw bytes (the webhook signatures are over the
 * exact bytes sent) and kept as req.rawBody; req.body is that text as JSON, or {} when it is not a JSON object. Routes
 * come before the files in assets/ (sails.config.paths.public, set in .sailsrc).
 */
const LIMIT = 1024 * 1024; // 1 MB

function readBody(req, res, next) {
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > LIMIT) tooLarge = true;
    else chunks.push(chunk);
  });
  req.on('end', () => {
    if (tooLarge) {
      return res.status(413).set('Cache-Control', 'no-store').json({ error: 'too_large', message: 'The request body is too large.' });
    }
    req.rawBody = Buffer.concat(chunks).toString('utf8');
    try {
      const value = JSON.parse(req.rawBody || '{}');
      req.body = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      req.body = {};
    }
    return next();
  });
  req.on('error', next);
}

module.exports.http = {
  middleware: {
    // No session, no favicon of Sails's own, no X-Powered-By header.
    order: ['cookieParser', 'bodyParser', 'compress', 'router', 'www'],
    bodyParser: readBody,
  },
};
