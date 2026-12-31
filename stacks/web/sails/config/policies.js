/**
 * Policies: the host dashboard's kit API needs the host code (api/policies/is-host.js); signing in and out does not.
 * Everything else is public.
 */
module.exports.policies = {
  HostController: {
    '*': 'is-host',
    login: true,
    logout: true,
  },
};
