/**
 * is-host: the host dashboard's kit API needs the host code (HOST_ACCESS_CODE; "demo" in demo mode): the kit_host
 * cookie set by POST /api/kit/host/login (web), or the X-Host-Code header (mobile apps). Otherwise 401 host_auth.
 */
const { hostAllowed } = require('../lib/service');
const { KitError } = require('../lib/respond');

module.exports = function isHost(req, res, proceed) {
  const cookie = typeof req.cookies?.kit_host === 'string' ? req.cookies.kit_host : null;
  if (hostAllowed(req.get('x-host-code') ?? null, cookie)) return proceed();
  return res.kitError(new KitError('host_auth', 'Sign in with the host code.', 401));
};
