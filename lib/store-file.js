/* File store: keeps everything in JSON files in a folder. Used for running on your own computer and in tests.
   Not for Vercel (its disk is wiped between requests). Same methods as store-pg.js. */
'use strict';
const fs = require('fs');
const path = require('path');
const Calc = require('../public/calc.js');

function createFileStore(dir) {
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  const F = { data: path.join(dir, 'payroll.json'), auth: path.join(dir, 'users.json'), log: path.join(dir, 'activity.log') };
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
  const write = (f, o) => { const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, f); };
  let store = read(F.data, null) || { version: 0, data: Calc.emptyState() };
  const auth = read(F.auth, null) || { users: {}, sessions: {}, meta: {} };
  auth.meta = auth.meta || {};
  const hits = new Map();
  const saveAuth = () => write(F.auth, auth);
  const clone = o => JSON.parse(JSON.stringify(o));

  return {
    kind: 'file',
    async getState() { return clone(store); },
    async getVersion() { return store.version; },
    async mutate(fn, today, tag) {
      const next = fn(clone(store.data));
      if (tag) write(path.join(dir, 'backups', `${tag}-${Date.now()}.json`), store.data);
      store = { version: store.version + 1, data: next };
      write(F.data, store);
      const daily = path.join(dir, 'backups', `payroll-${today}.json`);
      if (!fs.existsSync(daily)) write(daily, store.data);
      const all = fs.readdirSync(path.join(dir, 'backups')).filter(n => /^payroll-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
      for (const n of all.slice(0, Math.max(0, all.length - 90))) fs.unlinkSync(path.join(dir, 'backups', n));
      return clone(store);
    },
    async countUsers() { return Object.keys(auth.users).length; },
    async listUsers() { return Object.values(auth.users).map(clone); },
    async getUser(id) { return auth.users[id] ? clone(auth.users[id]) : null; },
    async getUserByName(n) { const u = Object.values(auth.users).find(x => x.username === n); return u ? clone(u) : null; },
    async createUser(u, signupOpen) {
      const first = !Object.keys(auth.users).length;
      if (!first && !signupOpen) return 'closed';
      if (Object.values(auth.users).some(x => x.username === u.username)) return 'taken';
      const nu = Object.assign({}, u, { role: first ? 'owner' : 'pending' });
      auth.users[nu.id] = nu; saveAuth();
      return clone(nu);
    },
    async updateUser(id, patch) { if (auth.users[id]) { Object.assign(auth.users[id], patch); saveAuth(); } },
    async deleteUser(id) { delete auth.users[id]; for (const [k, s] of Object.entries(auth.sessions)) if (s.uid === id) delete auth.sessions[k]; saveAuth(); },
    async getSession(h) { return auth.sessions[h] || null; },
    async createSession(h, uid, exp) {
      const now = Date.now();
      for (const [k, s] of Object.entries(auth.sessions)) if (s.exp < now) delete auth.sessions[k];
      auth.sessions[h] = { uid, exp }; saveAuth();
    },
    async deleteSession(h) { delete auth.sessions[h]; saveAuth(); },
    async deleteSessionsOf(uid) { for (const [k, s] of Object.entries(auth.sessions)) if (s.uid === uid) delete auth.sessions[k]; saveAuth(); },
    async getMeta(k) { return auth.meta[k]; },
    async setMeta(k, v) { auth.meta[k] = v; saveAuth(); },
    async hit(key) { (hits.get(key) || hits.set(key, []).get(key)).push(Date.now()); },
    async countHits(key, since) { const t = (hits.get(key) || []).filter(x => x >= since); hits.set(key, t); return t.length; },
    async log(user, whats) {
      const at = new Date().toISOString();
      try { fs.appendFileSync(F.log, whats.map(what => JSON.stringify({ at, user, what })).join('\n') + '\n'); } catch (e) { /* never block saving */ }
    },
    async readLog(n) {
      try {
        return fs.readFileSync(F.log, 'utf8').trim().split('\n').filter(Boolean).slice(-n).reverse()
          .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
      } catch (e) { return []; }
    }
  };
}
module.exports = { createFileStore };
