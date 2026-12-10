'use strict';
/* Server tests. Runs against the file store always, and against Postgres when TEST_DATABASE_URL is set
   (e.g. TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5433/payroll_test npm test). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { createServer } = require('../server.js');
const { createFileStore } = require('../lib/store-file.js');

const rate = { k: 'r0000001', basis: 'day', amt: 800, hpd: 8, from: '2026-11-01' };

function client(base) {
  let cookie = '';
  return async (method, url, body, extra) => {
    const h = Object.assign({ 'X-Requested-With': 'payroll' }, extra || {});
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let j = null; try { j = await res.json(); } catch (e) { /* not json */ }
    return { status: res.status, j, res };
  };
}

function suite(name, makeStore, cleanup) {
  test.describe(name, () => {
    let server, base, store;
    test.before(async () => { store = await makeStore(); server = createServer(store); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
    test.after(async () => { server.close(); if (cleanup) await cleanup(store); });

    test('full flow: owner, sign-up approval, roles, changes, backup, restore', async () => {
      const owner = client(base), mgr = client(base), anon = client(base);
      let r = await anon('GET', '/api/me');
      assert.equal(r.j.firstRun, true);
      r = await anon('GET', '/api/state'); assert.equal(r.status, 401);
      r = await owner('POST', '/api/signup', { username: 'Boss', name: 'Owner', password: 'short' }); assert.equal(r.status, 400);
      r = await owner('POST', '/api/signup', { username: 'Boss', name: 'Owner', password: 'longpassword1' });
      assert.equal(r.status, 200); assert.equal(r.j.user.role, 'owner'); assert.equal(r.j.user.username, 'boss');

      r = await mgr('POST', '/api/signup', { username: 'meena', name: 'Meena', password: 'password22' }); assert.equal(r.j.pending, true);
      r = await mgr('POST', '/api/login', { username: 'meena', password: 'password22' }); assert.equal(r.status, 403); assert.match(r.j.error, /waiting/);
      r = await mgr('GET', '/api/state'); assert.equal(r.status, 401);
      r = await mgr('POST', '/api/signup', { username: 'meena', name: 'X', password: 'password22' }); assert.equal(r.status, 409);
      r = await owner('POST', '/api/ops', { ops: [] }, { 'X-Requested-With': '' }); assert.equal(r.status, 403);

      r = await owner('GET', '/api/version'); assert.equal(r.j.waiting, 1);
      const users = (await owner('GET', '/api/users')).j.users;
      const m = users.find(u => u.username === 'meena');
      r = await owner('POST', '/api/users/role', { id: m.id, role: 'viewer' }); assert.equal(r.status, 200);
      r = await mgr('POST', '/api/login', { username: 'meena', password: 'password22' }); assert.equal(r.status, 200);
      r = await mgr('GET', '/api/state'); assert.equal(r.status, 200);
      r = await mgr('POST', '/api/ops', { ops: [{ t: 'set', f: { company: 'X', cur: 'INR' } }] }); assert.equal(r.status, 403);
      r = await mgr('GET', '/api/users'); assert.equal(r.status, 403);
      const me = users.find(u => u.username === 'boss');
      r = await owner('POST', '/api/users/role', { id: me.id, role: 'viewer' }); assert.equal(r.status, 400);

      await owner('POST', '/api/users/role', { id: m.id, role: 'manager' });
      r = await mgr('POST', '/api/ops', { ops: [{ t: 'emp', id: 'emp00001', f: { name: 'Ravi', desc: 'Operator', rate } }, { t: 'day', id: 'emp00001', ym: '2026-11', d: 3, v: 12 }] });
      assert.equal(r.status, 200); assert.equal(r.j.version, 1);
      assert.equal(r.j.data.months['2026-11'].emp00001.days[3], 12);
      r = await mgr('POST', '/api/ops', { ops: [{ t: 'day', id: 'emp00001', ym: '2026-11', d: 4, v: 8 }, { t: 'day', id: 'emp00001', ym: '2026-11', d: 40, v: 8 }] });
      assert.equal(r.status, 400); assert.match(r.j.error, /Day/);
      r = await owner('GET', '/api/state');
      assert.equal(r.j.version, 1); assert.equal(r.j.data.months['2026-11'].emp00001.days[4], undefined);

      r = await owner('GET', '/api/activity');
      assert.ok(r.j.items.some(x => /Ravi: day 3/.test(x.what) && x.user === 'meena'));

      r = await owner('GET', '/api/backup'); assert.equal(r.status, 200);
      assert.match(r.res.headers.get('content-disposition'), /attachment/);
      const backup = r.j;
      await owner('POST', '/api/ops', { ops: [{ t: 'empDel', id: 'emp00001' }] });
      r = await mgr('POST', '/api/restore', { data: backup }); assert.equal(r.status, 403);
      r = await owner('POST', '/api/restore', { data: { junk: 1 } }); assert.equal(r.status, 400);
      r = await owner('POST', '/api/restore', { data: backup }); assert.equal(r.status, 200);
      assert.equal(r.j.data.emps.emp00001.name, 'Ravi');

      r = await mgr('POST', '/api/password', { old: 'wrong', password: 'newpassword9' }); assert.equal(r.status, 400);
      r = await mgr('POST', '/api/password', { old: 'password22', password: 'newpassword9' }); assert.equal(r.status, 200);
      r = await mgr('GET', '/api/state'); assert.equal(r.status, 200);
      await owner('POST', '/api/users/role', { id: m.id, role: 'disabled' });
      r = await mgr('GET', '/api/state'); assert.equal(r.status, 401);

      await owner('POST', '/api/signup-open', { open: false });
      r = await anon('POST', '/api/signup', { username: 'late', name: 'Late', password: 'password33' }); assert.equal(r.status, 403);
      r = await anon('GET', '/api/me'); assert.equal(r.j.signupOpen, false);
      await owner('POST', '/api/signup-open', { open: true });

      await owner('POST', '/api/logout', {});
      r = await owner('GET', '/api/state'); assert.equal(r.status, 401);
    });

    test('20 people saving at the same moment: nothing lost', async () => {
      const o = client(base);
      await o('POST', '/api/login', { username: 'boss', password: 'longpassword1' });
      await Promise.all(Array.from({ length: 20 }, (_, i) => o('POST', '/api/ops', { ops: [{ t: 'day', id: 'emp00001', ym: '2026-12', d: i + 1, v: 8 }] })));
      const r = await o('GET', '/api/state');
      assert.equal(Object.keys(r.j.data.months['2026-12'].emp00001.days).length, 20);
    });

    test('static files, path traversal and security headers', async () => {
      const res = await fetch(base + '/');
      assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.match(await res.text(), /<title>/);
      for (const p of ['/../server.js', '/%2e%2e/server.js', '/..%2fdata/users.json', '/%E0%A4%A']) assert.notEqual((await fetch(base + p)).status, 200, p);
      assert.equal((await fetch(base + '/calc.js')).status, 200);
    });

    test('login rate limit', async () => {
      const c = client(base); let last;
      for (let i = 0; i < 12; i++) last = await c('POST', '/api/login', { username: 'boss', password: 'nope' + i });
      assert.equal(last.status, 429);
    });
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'payroll-'));
suite('file store', () => createFileStore(dir), () => fs.rmSync(dir, { recursive: true, force: true }));

if (process.env.TEST_DATABASE_URL) {
  const { createPgStore } = require('../lib/store-pg.js');
  const { Client } = require('pg');
  suite('postgres store', async () => {
    const c = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await c.connect();
    await c.query('DROP TABLE IF EXISTS pr_state, pr_backups, pr_users, pr_sessions, pr_meta, pr_hits, pr_log'); await c.end();
    return createPgStore(process.env.TEST_DATABASE_URL);
  }, async s => {
    const c = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await c.connect();
    const b = await c.query("SELECT count(*) AS n FROM pr_backups WHERE name LIKE 'payroll-%'"); await c.end();
    assert.equal(+b.rows[0].n, 1, 'one daily backup row');
    await s.end();
  });

  /* the Vercel entry point, called the way Vercel calls it after the rewrite in vercel.json */
  test('vercel function routes /api/index?p=me', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const fn = require('../api/index.js');
    const srv = http.createServer((req, res) => fn(req, res));
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/index?p=me`);
    const j = await r.json();
    assert.equal(r.status, 200); assert.ok('firstRun' in j);
    const r2 = await fetch(`http://127.0.0.1:${srv.address().port}/api/index?p=nope`);
    assert.equal(r2.status, 401); // unknown paths need sign-in first
    srv.close();
  });
}
