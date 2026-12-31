/**
 * Logging: info and up (LOG_LEVEL to change it, e.g. silly, verbose, warn, error), without the ASCII ship at start.
 */
module.exports.log = {
  level: process.env.LOG_LEVEL || 'info',
  noShip: true,
};
