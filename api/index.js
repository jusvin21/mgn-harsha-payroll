/* Vercel serverless function: every /api/* request lands here (see vercel.json). */
'use strict';
const { createHandler } = require('../lib/core.js');
const { createPgStore } = require('../lib/store-pg.js');

/* The Neon integration names the variable DATABASE_URL, or PREFIX_DATABASE_URL if a prefix was chosen when connecting. */
function findDbUrl() {
  /* SG_DATABASE_URL is the Singapore database (closest to India); it wins over the older US one. */
  const env = process.env;
  for (const k of ['SG_DATABASE_URL', 'DATABASE_URL', 'POSTGRES_URL', 'NEON_DATABASE_URL']) if (env[k]) return env[k];
  const k = Object.keys(env).sort().find(n => /(^|_)(DATABASE_URL|POSTGRES_URL)$/.test(n) && /^postgres(ql)?:\/\//.test(env[n] || ''));
  return k ? env[k] : '';
}

let handler = null;
module.exports = async (req, res) => {
  if (!handler) {
    try { handler = createHandler(createPgStore(findDbUrl()), { trustProxy: true }); }
    catch (e) { res.statusCode = 500; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ error: e.message })); }
  }
  const url = new URL(req.url, 'http://x');
  const p = url.searchParams.get('p');
  const path = p !== null ? '/api/' + p.replace(/^\/+/, '') : url.pathname;
  return handler(req, res, path);
};
