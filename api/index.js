/* Vercel serverless function: every /api/* request lands here (see vercel.json). */
'use strict';
const { createHandler } = require('../lib/core.js');
const { createPgStore } = require('../lib/store-pg.js');

let handler = null;
module.exports = async (req, res) => {
  if (!handler) {
    try { handler = createHandler(createPgStore(process.env.DATABASE_URL || process.env.POSTGRES_URL), { trustProxy: true }); }
    catch (e) { res.statusCode = 500; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ error: e.message })); }
  }
  const url = new URL(req.url, 'http://x');
  const p = url.searchParams.get('p');
  const path = p !== null ? '/api/' + p.replace(/^\/+/, '') : url.pathname;
  return handler(req, res, path);
};
