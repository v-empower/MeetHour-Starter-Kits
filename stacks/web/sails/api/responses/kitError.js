/**
 * res.kitError(err): the kit API's error answer, { error, message } with the contract's status (api/lib/respond.js
 * failure() maps kit rules, Meet Hour and Stripe errors), never cached.
 */
const { failure } = require('../lib/respond');

module.exports = function kitError(/** @type {unknown} */ err) {
  const [status, answer] = failure(err);
  return this.res.status(status).set('Cache-Control', 'no-store').json(answer);
};
