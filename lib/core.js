/* API request handler shared by the Vercel function (api/index.js) and the local server (server.js).
   It never touches storage directly: everything goes through a store (lib/store-pg.js or lib/store-file.js). */
'use strict';
const crypto = require('crypto');
const Calc = require('../public/calc.js');

const SESSION_DAYS = 30;
const ROLES = ['owner', 'manager', 'viewer', 'pending', 'disabled'];
const LIMIT = 10, WINDOW_MS = 15 * 60e3;

const hashPw = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, (e, k) => e ? no(e) : ok(k.toString('hex'))));
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
async function checkPw(u, pw) { const h = Buffer.from(await hashPw(pw, u.salt), 'hex'); const k = Buffer.from(u.hash, 'hex'); return h.length === k.length && crypto.timingSafeEqual(h, k); }
async function pwFields(pw) { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: await hashPw(pw, salt) }; }
function pwProblem(pw) { if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters'; if (pw.length > 200) return 'Password is too long'; return null; }
const pub = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, created: u.created });
const canEdit = u => u && (u.role === 'owner' || u.role === 'manager');
const active = u => u && ['owner', 'manager', 'viewer'].includes(u.role);

function send(res, code, obj, extraHeaders) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders || {})) res.setHeader(k, v);
  res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
}
const err = (res, code, msg, extra) => send(res, code, Object.assign({ error: msg }, extra || {}));
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/* Read a JSON body. Vercel may already have parsed it into req.body. */
function readBody(req, limit) {
  if (req.body !== undefined && req.body !== null && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    const s = String(req.body);
    if (s.length > limit) return Promise.reject(new HttpError(413, 'Too large'));
    try { return Promise.resolve(s ? JSON.parse(s) : {}); } catch (e) { return Promise.reject(new HttpError(400, 'Bad JSON')); }
  }
  return new Promise((ok, no) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > limit) { no(new HttpError(413, 'Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { no(new HttpError(400, 'Bad JSON')); } });
    req.on('error', no);
  });
}

function describe(op, s) {
  const n = op.id && s.emps[op.id] ? s.emps[op.id].name : (op.id ? 'a removed employee' : '');
  const basis = b => b === 'hour' ? 'per hour' : b === 'day' ? 'per day' : 'per month';
  switch (op.t) {
    case 'emp': return `Saved employee ${n}`;
    case 'rate': return `${n}: rate ${op.e.amt} ${basis(op.e.basis)} from ${op.e.from}`;
    case 'rateDel': return `${n}: removed a rate entry`;
    case 'empDel': return 'Deleted an employee and their records';
    case 'day': return `${n}: day ${op.d} ${op.ym} set to ${op.v === null || op.v === '' ? 'blank' : op.v}`;
    case 'days': return `Marked ${op.list.length} people for day ${op.d} ${op.ym}`;
    case 'total': return `${n}: total hours for ${op.ym} set to ${op.v === null ? 'register sum' : op.v}`;
    case 'adv': return `${n}: advance ${op.e.amt} on ${op.e.date}`;
    case 'advDel': return `${n}: removed an advance in ${op.ym}`;
    case 'adj': return `${n}: ${op.e.kind === 'add' ? 'bonus' : 'deduction'} ${op.e.amt} (${op.e.label}) in ${op.ym}`;
    case 'adjDel': return `${n}: removed a bonus or deduction in ${op.ym}`;
    case 'noAdv': return `${n}: ${op.v ? 'no advance' : 'advance expected'} for ${op.ym}`;
    case 'sal': return op.v ? `${n}: salary ${op.v.amt} paid for ${op.ym}` : `${n}: salary record removed for ${op.ym}`;
    case 'set': return 'Changed settings';
    default: return String(op.t);
  }
}

function createHandler(store, opts) {
  opts = opts || {};
  const trustProxy = opts.trustProxy !== undefined ? opts.trustProxy : process.env.TRUST_PROXY === '1';
  const isSecure = req => process.env.SECURE_COOKIE === '1' || (trustProxy && req.headers['x-forwarded-proto'] === 'https') || !!(req.socket && req.socket.encrypted);
  const cookie = (req, val, maxAge) => `sid=${val}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isSecure(req) ? '; Secure' : ''}`;
  const clientIp = req => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || (req.socket && req.socket.remoteAddress) || 'unknown';
  const token = req => { const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || ''); return m ? m[1] : null; };

  async function currentUser(req) {
    const t = token(req); if (!t) return null;
    const s = await store.getSession(sha(t));
    if (!s || s.exp < Date.now()) return null;
    return store.getUser(s.uid);
  }
  async function newSession(req, res, uid) {
    const t = crypto.randomBytes(32).toString('hex');
    await store.createSession(sha(t), uid, Date.now() + SESSION_DAYS * 864e5);
    res.setHeader('Set-Cookie', cookie(req, t, SESSION_DAYS * 86400));
  }
  async function limited(key) { return (await store.countHits(key, Date.now() - WINDOW_MS)) >= LIMIT; }
  const owners = users => users.filter(u => u.role === 'owner');

  return async function handle(req, res, p) {
    try {
      return await route(req, res, p);
    } catch (e) {
      if (e.status) return err(res, e.status, e.message);
      console.error(e);
      if (!res.headersSent) return err(res, 500, 'Server error. Nothing was saved; please try again.');
    }
  };

  async function route(req, res, p) {
    if (req.method === 'POST' && req.headers['x-requested-with'] !== 'payroll') return err(res, 403, 'Missing request header');
    const ip = clientIp(req);
    const u = await currentUser(req);

    if (p === '/api/me' && req.method === 'GET') {
      return send(res, 200, { user: u ? pub(u) : null, firstRun: (await store.countUsers()) === 0, signupOpen: (await store.getMeta('signupOpen')) !== false });
    }
    if (p === '/api/signup' && req.method === 'POST') {
      if (await limited('signup:' + ip)) return err(res, 429, 'Too many sign-ups from this network. Try again in 15 minutes.');
      await store.hit('signup:' + ip);
      const b = await readBody(req, 10e3);
      const username = String(b.username || '').trim().toLowerCase();
      const name = String(b.name || '').trim().slice(0, 60);
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) return err(res, 400, 'Username: 3 to 30 letters, numbers, dot, dash or underscore');
      if (!name) return err(res, 400, 'Your name is required');
      const pp = pwProblem(b.password); if (pp) return err(res, 400, pp);
      const signupOpen = (await store.getMeta('signupOpen')) !== false;
      const nu = Object.assign({ id: Calc.newId(), username, name, created: new Date().toISOString() }, await pwFields(b.password));
      // the store makes the very first account the owner, atomically, and refuses when sign-up is closed
      const made = await store.createUser(nu, signupOpen);
      if (made === 'taken') return err(res, 409, 'That username is taken');
      if (made === 'closed') return err(res, 403, 'Sign-up is closed. Ask the owner to open it.');
      await store.log(made.username, [made.role === 'owner' ? 'Created the owner account' : 'Signed up (waiting for approval)']);
      if (made.role === 'owner') { await newSession(req, res, made.id); return send(res, 200, { user: pub(made) }); }
      return send(res, 200, { pending: true });
    }
    if (p === '/api/login' && req.method === 'POST') {
      if (await limited('login:' + ip)) return err(res, 429, 'Too many attempts. Try again in 15 minutes.');
      const b = await readBody(req, 10e3);
      const x = await store.getUserByName(String(b.username || '').trim().toLowerCase());
      if (!x || typeof b.password !== 'string' || !(await checkPw(x, b.password))) { await store.hit('login:' + ip); return err(res, 401, 'Wrong username or password'); }
      if (x.role === 'pending') return err(res, 403, 'Your account is waiting for the owner to approve it.');
      if (x.role === 'disabled') return err(res, 403, 'This account has been switched off by the owner.');
      await newSession(req, res, x.id);
      return send(res, 200, { user: pub(x) });
    }
    if (p === '/api/logout' && req.method === 'POST') {
      const t = token(req); if (t) await store.deleteSession(sha(t));
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
    }

    if (!active(u)) return err(res, 401, 'Please sign in');

    if (p === '/api/state' && req.method === 'GET') return send(res, 200, await store.getState());
    if (p === '/api/version' && req.method === 'GET') {
      const waiting = u.role === 'owner' ? (await store.listUsers()).filter(x => x.role === 'pending').length : 0;
      return send(res, 200, { version: await store.getVersion(), waiting });
    }
    if (p === '/api/ops' && req.method === 'POST') {
      if (!canEdit(u)) return err(res, 403, 'You have view-only access');
      const b = await readBody(req, 1e6);
      if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 200) return err(res, 400, 'Bad request');
      let result;
      try {
        result = await store.mutate(data => { for (const op of b.ops) Calc.apply(data, op); return data; }, Calc.localToday());
      } catch (e) { if (e.bad) return err(res, 400, e.message); throw e; }
      await store.log(u.username, b.ops.map(op => describe(op, result.data)));
      return send(res, 200, result);
    }
    if (p === '/api/backup' && req.method === 'GET') {
      if (!canEdit(u)) return err(res, 403, 'Only owners and managers can download backups');
      const s = await store.getState();
      return send(res, 200, JSON.stringify(s.data, null, 1), { 'Content-Disposition': `attachment; filename="payroll-backup-${Calc.localToday()}.json"` });
    }
    if (p === '/api/restore' && req.method === 'POST') {
      if (u.role !== 'owner') return err(res, 403, 'Only the owner can restore a backup');
      const b = await readBody(req, 4e6);
      let clean;
      try { clean = Calc.sanitize(b.data); } catch (e) { if (e.bad) return err(res, 400, 'Backup file problem: ' + e.message); throw e; }
      const result = await store.mutate(() => clean, Calc.localToday(), 'before-restore');
      await store.log(u.username, ['Restored data from a backup file']);
      return send(res, 200, result);
    }
    if (p === '/api/password' && req.method === 'POST') {
      const b = await readBody(req, 10e3);
      if (typeof b.old !== 'string' || !(await checkPw(u, b.old))) return err(res, 400, 'Current password is wrong');
      const pp = pwProblem(b.password); if (pp) return err(res, 400, pp);
      await store.updateUser(u.id, await pwFields(b.password));
      await store.deleteSessionsOf(u.id);
      await newSession(req, res, u.id);
      await store.log(u.username, ['Changed own password']);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/activity' && req.method === 'GET') {
      if (!canEdit(u)) return err(res, 403, 'Not allowed');
      return send(res, 200, { items: await store.readLog(300) });
    }

    if (p.startsWith('/api/users') || p === '/api/signup-open') {
      if (u.role !== 'owner') return err(res, 403, 'Only the owner can manage accounts');
      if (p === '/api/users' && req.method === 'GET') return send(res, 200, { users: (await store.listUsers()).map(pub), signupOpen: (await store.getMeta('signupOpen')) !== false });
      if (req.method !== 'POST') return err(res, 405, 'Method not allowed');
      const b = await readBody(req, 10e3);
      if (p === '/api/signup-open') { await store.setMeta('signupOpen', !!b.open); await store.log(u.username, [(b.open ? 'Opened' : 'Closed') + ' sign-up']); return send(res, 200, { ok: true }); }
      const t = typeof b.id === 'string' ? await store.getUser(b.id) : null;
      if (!t) return err(res, 404, 'No such account');
      const all = await store.listUsers();
      if (p === '/api/users/role') {
        if (!ROLES.includes(b.role)) return err(res, 400, 'Bad role');
        if (t.role === 'owner' && b.role !== 'owner' && owners(all).length < 2) return err(res, 400, 'There must always be at least one owner');
        await store.updateUser(t.id, { role: b.role });
        if (!active({ role: b.role })) await store.deleteSessionsOf(t.id);
        await store.log(u.username, [`Set ${t.username} to ${b.role}`]);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/users/reset') {
        const pp = pwProblem(b.password); if (pp) return err(res, 400, pp);
        await store.updateUser(t.id, await pwFields(b.password));
        await store.deleteSessionsOf(t.id);
        await store.log(u.username, [`Reset the password of ${t.username}`]);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/users/delete') {
        if (t.id === u.id) return err(res, 400, "You can't delete your own account");
        if (t.role === 'owner' && owners(all).length < 2) return err(res, 400, 'There must always be at least one owner');
        await store.deleteUser(t.id);
        await store.log(u.username, [`Deleted the account ${t.username}`]);
        return send(res, 200, { ok: true });
      }
    }
    return err(res, 404, 'Not found');
  }
}

module.exports = { createHandler };
