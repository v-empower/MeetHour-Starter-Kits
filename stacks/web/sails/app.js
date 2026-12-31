/**
 * Meet Hour starter kit: the web app and kit API (Sails.js). npm run dev / npm start, or docker compose up from the kit
 * folder. Hooks this kit does not use (ORM, sockets, Grunt, sessions, blueprints, i18n) are off in .sailsrc.
 */
process.chdir(__dirname);

const { join } = require('node:path');
const { loadEnvFile } = require('./api/lib/env');

// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && npm run dev)
// read that file too, after this app's own .env if it has one; variables already set (Docker, the shell) win.
loadEnvFile(join(__dirname, '.env'));
loadEnvFile(join(__dirname, '..', '.env'));

const sails = require('sails');
const rc = require('sails/accessible/rc');

sails.lift({
  ...rc('sails'),
  port: Number(process.env.PORT || 1337),
  explicitHost: process.env.HOST || undefined,
}, (err) => {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`Meet Hour starter kit on http://localhost:${sails.config.port}`);
});
