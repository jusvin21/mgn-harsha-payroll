/* Postgres store, used on Vercel (Neon, Supabase or any Postgres). Tables are created on first use.
   Connection string comes from DATABASE_URL (or POSTGRES_URL), which the Vercel Neon integration sets for you. */
'use strict';
const { Pool } = require('pg');
const Calc = require('../public/calc.js');

function createPgStore(url) {
  if (!url) throw new Error('No database found. In Vercel open Storage, connect a Neon Postgres database to this project, then Redeploy.');
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } });
  pool.on('error', e => console.error('pg pool error', e.message));
  const q = (text, params) => pool.query(text, params);

  let ready = null;
  function init() {
    if (!ready) ready = (async () => {
      const c = await pool.connect();
      try {
        await c.query('SELECT pg_advisory_lock(727001)');
        await c.query(`
          CREATE TABLE IF NOT EXISTS pr_state (id int PRIMARY KEY, version int NOT NULL, data jsonb NOT NULL);
          CREATE TABLE IF NOT EXISTS pr_backups (name text PRIMARY KEY, created timestamptz NOT NULL DEFAULT now(), data jsonb NOT NULL);
          CREATE TABLE IF NOT EXISTS pr_users (id text PRIMARY KEY, username text UNIQUE NOT NULL, name text NOT NULL, role text NOT NULL, salt text NOT NULL, hash text NOT NULL, created text NOT NULL);
          CREATE TABLE IF NOT EXISTS pr_sessions (hash text PRIMARY KEY, uid text NOT NULL, exp bigint NOT NULL);
          CREATE TABLE IF NOT EXISTS pr_meta (k text PRIMARY KEY, v jsonb);
          CREATE TABLE IF NOT EXISTS pr_hits (key text NOT NULL, at bigint NOT NULL);
          CREATE INDEX IF NOT EXISTS pr_hits_key ON pr_hits (key, at);
          CREATE TABLE IF NOT EXISTS pr_log (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), username text NOT NULL, what text NOT NULL);`);
        await c.query('INSERT INTO pr_state (id, version, data) VALUES (1, 0, $1) ON CONFLICT (id) DO NOTHING', [Calc.emptyState()]);
      } finally {
        await c.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
        c.release();
      }
    })().catch(e => { ready = null; throw e; });
    return ready;
  }
  async function tx(fn) {
    await init();
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { c.release(); }
  }
  const row = u => u && { id: u.id, username: u.username, name: u.name, role: u.role, salt: u.salt, hash: u.hash, created: u.created };

  return {
    kind: 'postgres',
    async getState() { await init(); const r = await q('SELECT version, data FROM pr_state WHERE id = 1'); return { version: r.rows[0].version, data: r.rows[0].data }; },
    async getVersion() { await init(); return (await q('SELECT version FROM pr_state WHERE id = 1')).rows[0].version; },
    /* Read, change and save the payroll data as one locked step, so two people saving at once never overwrite each other. */
    mutate(fn, today, tag) {
      return tx(async c => {
        const cur = (await c.query('SELECT version, data FROM pr_state WHERE id = 1 FOR UPDATE')).rows[0];
        const next = fn(cur.data);
        if (tag) await c.query('INSERT INTO pr_backups (name, data) VALUES ($1, $2)', [`${tag}-${Date.now()}`, cur.data]);
        const v = cur.version + 1;
        await c.query('UPDATE pr_state SET version = $1, data = $2 WHERE id = 1', [v, next]);
        const ins = await c.query('INSERT INTO pr_backups (name, data) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [`payroll-${today}`, next]);
        if (ins.rowCount) await c.query(`DELETE FROM pr_backups WHERE name LIKE 'payroll-%' AND name NOT IN (SELECT name FROM pr_backups WHERE name LIKE 'payroll-%' ORDER BY name DESC LIMIT 90)`);
        return { version: v, data: next };
      });
    },
    async countUsers() { await init(); return +(await q('SELECT count(*) AS n FROM pr_users')).rows[0].n; },
    async listUsers() { await init(); return (await q('SELECT * FROM pr_users ORDER BY created')).rows.map(row); },
    async getUser(id) { await init(); return row((await q('SELECT * FROM pr_users WHERE id = $1', [id])).rows[0]) || null; },
    async getUserByName(n) { await init(); return row((await q('SELECT * FROM pr_users WHERE username = $1', [n])).rows[0]) || null; },
    createUser(u, signupOpen) {
      return tx(async c => {
        await c.query('SELECT pg_advisory_xact_lock(727002)');
        const first = +(await c.query('SELECT count(*) AS n FROM pr_users')).rows[0].n === 0;
        if (!first && !signupOpen) return 'closed';
        if ((await c.query('SELECT 1 FROM pr_users WHERE username = $1', [u.username])).rowCount) return 'taken';
        const nu = Object.assign({}, u, { role: first ? 'owner' : 'pending' });
        await c.query('INSERT INTO pr_users (id, username, name, role, salt, hash, created) VALUES ($1,$2,$3,$4,$5,$6,$7)', [nu.id, nu.username, nu.name, nu.role, nu.salt, nu.hash, nu.created]);
        return nu;
      });
    },
    async updateUser(id, patch) {
      await init();
      const cols = Object.keys(patch).filter(k => ['name', 'role', 'salt', 'hash'].includes(k));
      if (!cols.length) return;
      await q(`UPDATE pr_users SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map(k => patch[k])]);
    },
    async deleteUser(id) { await init(); await q('DELETE FROM pr_sessions WHERE uid = $1', [id]); await q('DELETE FROM pr_users WHERE id = $1', [id]); },
    async getSession(h) { await init(); const r = (await q('SELECT uid, exp FROM pr_sessions WHERE hash = $1', [h])).rows[0]; return r ? { uid: r.uid, exp: +r.exp } : null; },
    async createSession(h, uid, exp) { await init(); await q('DELETE FROM pr_sessions WHERE exp < $1', [Date.now()]); await q('INSERT INTO pr_sessions (hash, uid, exp) VALUES ($1, $2, $3)', [h, uid, exp]); },
    async deleteSession(h) { await init(); await q('DELETE FROM pr_sessions WHERE hash = $1', [h]); },
    async deleteSessionsOf(uid) { await init(); await q('DELETE FROM pr_sessions WHERE uid = $1', [uid]); },
    async getMeta(k) { await init(); const r = (await q('SELECT v FROM pr_meta WHERE k = $1', [k])).rows[0]; return r ? r.v : undefined; },
    async setMeta(k, v) { await init(); await q('INSERT INTO pr_meta (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v', [k, JSON.stringify(v)]); },
    async hit(key) { await init(); await q('INSERT INTO pr_hits (key, at) VALUES ($1, $2)', [key, Date.now()]); },
    async countHits(key, since) {
      await init();
      await q('DELETE FROM pr_hits WHERE at < $1', [Date.now() - 864e5]);
      return +(await q('SELECT count(*) AS n FROM pr_hits WHERE key = $1 AND at >= $2', [key, since])).rows[0].n;
    },
    async log(user, whats) {
      try {
        await init();
        await q('INSERT INTO pr_log (username, what) SELECT $1, unnest($2::text[])', [user, whats]);
        await q('DELETE FROM pr_log WHERE id < (SELECT max(id) - 5000 FROM pr_log)');
      } catch (e) { console.error('activity log failed', e.message); }
    },
    async readLog(n) { await init(); return (await q('SELECT at, username AS user, what FROM pr_log ORDER BY id DESC LIMIT $1', [n])).rows.map(r => ({ at: new Date(r.at).toISOString(), user: r.user, what: r.what })); },
    end() { return pool.end(); }
  };
}
module.exports = { createPgStore };
