#!/usr/bin/env node
/* Run the app on your own computer:  node server.js
   Uses Postgres when DATABASE_URL is set, otherwise keeps data in ./data (JSON files).
   PORT (default 3000), HOST (default 127.0.0.1), DATA_DIR (default ./data). On Vercel this file is not used. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createHandler } = require('./lib/core.js');

const PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, 'vercel.json'), 'utf8'));
const HEADERS = vercel.headers[0].headers;

function makeStore() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) return require('./lib/store-pg.js').createPgStore(url);
  return require('./lib/store-file.js').createFileStore(path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')));
}

function createServer(store) {
  const handle = createHandler(store, { trustProxy: process.env.TRUST_PROXY === '1' });
  return http.createServer((req, res) => {
    for (const h of HEADERS) res.setHeader(h.key, h.value);
    let p;
    try { p = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) { res.statusCode = 400; return res.end('Bad URL'); }
    if (p.startsWith('/api/')) return handle(req, res, p);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
    if (p === '/') p = '/index.html';
    const f = path.normalize(path.join(PUB, p));
    if (!f.startsWith(PUB + path.sep)) { res.statusCode = 404; return res.end('Not found'); }
    fs.readFile(f, (e, buf) => {
      if (e) { res.statusCode = 404; return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  });
}

if (require.main === module) {
  const store = makeStore();
  const PORT = +process.env.PORT || 3000, HOST = process.env.HOST || '127.0.0.1';
  createServer(store).listen(PORT, HOST, () => console.log(`Payroll on http://${HOST}:${PORT}  (storage: ${store.kind})`));
}
module.exports = { createServer };
