/* Shared pay logic for the browser (window.Calc) and the server (require). No dependencies.

   THE RULES (kept in one place so they are easy to check):
   1. A person's pay rate is a list of dated entries (joining rate + increments). Each entry says
      "from this date: amount per hour / per day / per month, hours per day, working days a month".
   2. Hourly rate of an entry: per hour = amount; per day = amount / hours per day;
      per month = amount / (working days x hours per day).
   3. The rate for a day is the latest entry whose start date is on or before that day
      (days before the first entry use the first entry).
   4. Gross for a month = sum over marked days of (hours that day x hourly rate that day).
      If a total is typed for the month instead, the hours are shared out over the calendar days
      of the month, so each rate period gets hours in proportion to its number of days.
   5. Net salary (paid on the 10th of the next month) = gross + bonuses - deductions - advances.
   6. Advances are paid on the 25th (any number per month). A month whose salary is recorded is
      locked: its hours, advances, bonuses, deductions and rates can't change until the salary record is removed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const r2 = v => Math.round((+v || 0) * 100) / 100;
  const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
  const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const ID = /^[A-Za-z0-9_-]{4,32}$/;
  const BASES = ['hour', 'day', 'month'];
  const MARKS = ['A', 'L']; // absent, leave (no pay)

  function ymAdd(m, d) {
    let [y, mo] = m.split('-').map(Number);
    mo += d;
    while (mo > 12) { mo -= 12; y++; }
    while (mo < 1) { mo += 12; y--; }
    return `${y}-${pad(mo)}`;
  }
  const daysIn = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
  const advDue = m => m + '-25';
  const salDue = m => ymAdd(m, 1) + '-10';
  const localToday = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const realDate = s => { if (typeof s !== 'string' || !DATE.test(s)) return false; const [y, m, d] = s.split('-').map(Number); return d <= new Date(y, m, 0).getDate(); };

  /* Rule 2 */
  function hourly(x) {
    if (!x) return 0;
    const a = +x.amt || 0, h = +x.hpd || 0;
    if (x.basis === 'hour') return a;
    if (!h) return 0;
    if (x.basis === 'day') return a / h;
    const d = +x.wdays || 0;
    return d ? a / (d * h) : 0;
  }
  /* Rule 3 */
  function rateOn(e, date) {
    const rs = (e && e.rates) || [];
    if (!rs.length) return null;
    let cur = rs[0];
    for (const x of rs) if (x.from <= date) cur = x;
    return cur;
  }

  const emptyRec = () => ({ days: {}, total: null, adv: [], adj: [], noAdv: false, sal: null });
  const rec = (s, id, ym) => (s.months[ym] && s.months[ym][id]) || emptyRec();

  /* Rules 4 and 5: everything about one person's month. */
  function monthCalc(e, r, ym) {
    r = r || emptyRec();
    const N = daysIn(ym);
    const typed = r.total !== null && r.total !== undefined;
    let sum = 0, worked = 0, absent = 0, leave = 0;
    const cnt = { 8: 0, 10: 0, 12: 0, o: 0 };
    const lines = new Map(); // rate entry -> {hours, amt}
    const addLine = (x, h) => {
      const l = lines.get(x) || { rate: hourly(x), hours: 0, amt: 0, entry: x };
      l.hours += h; l.amt += h * l.rate; lines.set(x, l);
    };
    for (const [d, v] of Object.entries(r.days || {})) {
      if (v === 'A') { absent++; continue; }
      if (v === 'L') { leave++; continue; }
      const h = +v;
      if (!h) continue;
      worked++; sum += h;
      if (cnt[h] !== undefined) cnt[h]++; else cnt.o++;
      if (!typed) addLine(rateOn(e, `${ym}-${pad(d)}`), h);
    }
    if (typed && +r.total > 0) {
      const per = new Map(); // rate entry -> calendar days it covers this month
      for (let d = 1; d <= N; d++) { const x = rateOn(e, `${ym}-${pad(d)}`); per.set(x, (per.get(x) || 0) + 1); }
      for (const [x, days] of per) addLine(x, +r.total * days / N);
    }
    const ls = [...lines.values()].map(l => ({ rate: l.rate, hours: r2(l.hours), amt: r2(l.amt), entry: l.entry }))
      .sort((a, b) => ((a.entry && a.entry.from) || '').localeCompare((b.entry && b.entry.from) || ''));
    const hours = r2(typed ? +r.total : sum);
    const gross = r2(ls.reduce((t, l) => t + l.amt, 0));
    const adv = r2((r.adv || []).reduce((t, x) => t + (+x.amt || 0), 0));
    const bonus = r2((r.adj || []).filter(x => x.kind === 'add').reduce((t, x) => t + (+x.amt || 0), 0));
    const ded = r2((r.adj || []).filter(x => x.kind === 'ded').reduce((t, x) => t + (+x.amt || 0), 0));
    const net = r2(gross + bonus - ded - adv);
    const rate = hourly(rateOn(e, `${ym}-${pad(N)}`)); // rate in force at month end, for display
    return { sum: r2(sum), worked, absent, leave, cnt, typed, hours, rate, lines: ls, gross, adv, bonus, ded, net, r };
  }

  function terms(x, money) {
    if (!x) return '';
    const m = money || (v => String(v));
    const b = { hour: 'per hour', day: 'per day', month: 'per month' }[x.basis] || '';
    let t = `${m(x.amt)} ${b}`;
    if (x.basis !== 'hour' && x.hpd) t += ` · ${x.hpd} hrs/day`;
    if (x.basis === 'month' && x.wdays) t += ` · ${x.wdays} days`;
    return t;
  }

  /* Who still has to be paid, as of `today` (YYYY-MM-DD). */
  function pending(s, today) {
    const cur = today.slice(0, 7), out = [];
    for (const e of Object.values(s.emps)) {
      if (e.active === false) continue;
      if (e.joined && e.joined.slice(0, 7) > cur) continue;
      const r = rec(s, e.id, cur);
      if (!r.adv.length && !r.noAdv && !r.sal) out.push({ t: 'adv', id: e.id, ym: cur, due: advDue(cur) });
    }
    for (const ym of Object.keys(s.months)) {
      if (ym >= cur) continue;
      for (const [id, r] of Object.entries(s.months[ym])) {
        const e = s.emps[id];
        if (!e || r.sal) continue;
        const c = monthCalc(e, r, ym);
        if (!c.hours && !c.adv && !c.bonus && !c.ded) continue;
        out.push({ t: 'sal', id, ym, due: salDue(ym), amt: c.net });
      }
    }
    return out.sort((a, b) => a.due.localeCompare(b.due) || a.t.localeCompare(b.t));
  }

  /* A person's full history: one row per month (newest first) and a dated list of events. */
  function ledger(s, id) {
    const e = s.emps[id];
    if (!e) return { months: [], events: [], tot: { hours: 0, gross: 0, adv: 0, paid: 0 } };
    const months = Object.keys(s.months).filter(m => s.months[m][id]).sort().reverse()
      .map(m => Object.assign({ ym: m }, monthCalc(e, s.months[m][id], m)));
    const events = [];
    (e.rates || []).forEach((x, i) => events.push({ date: x.from, kind: i ? 'inc' : 'join', x, note: x.note }));
    for (const mo of months) {
      for (const a of mo.r.adv) events.push({ date: a.date, kind: 'adv', amt: a.amt, ym: mo.ym, note: a.note });
      for (const a of mo.r.adj) events.push({ date: salDue(mo.ym), kind: a.kind, amt: a.amt, ym: mo.ym, note: a.label });
      if (mo.r.sal) events.push({ date: mo.r.sal.date, kind: 'sal', amt: mo.r.sal.amt, ym: mo.ym, note: mo.r.sal.note });
    }
    if (e.left) events.push({ date: e.left, kind: 'left' });
    events.sort((a, b) => b.date.localeCompare(a.date));
    const tot = months.reduce((t, m) => ({ hours: t.hours + m.hours, gross: t.gross + m.gross, adv: t.adv + m.adv, paid: t.paid + (m.r.sal ? m.r.sal.amt : 0) }), { hours: 0, gross: 0, adv: 0, paid: 0 });
    for (const k in tot) tot[k] = r2(tot[k]);
    return { months, events, tot };
  }

  /* ---------- validation ---------- */
  function fail(m) { const e = new Error(m); e.bad = true; throw e; }
  const str = (v, max, name, req) => {
    if (v === undefined || v === null) v = '';
    if (typeof v !== 'string') fail(name + ' must be text');
    v = v.trim();
    if (v.length > max) fail(name + ' is too long');
    if (req && !v) fail(name + ' is required');
    return v;
  };
  const num = (v, min, max, name) => {
    if (typeof v === 'string' && v.trim() !== '') v = +v;
    if (typeof v !== 'number' || !isFinite(v)) fail(name + ' must be a number');
    if (v < min || v > max) fail(`${name} must be between ${min} and ${max}`);
    return r2(v);
  };
  const int = (v, min, max, name) => { const n = num(v, min, max, name); if (!Number.isInteger(n)) fail(name + ' must be a whole number'); return n; };
  const optNum = (v, min, max, name) => (v === null || v === undefined || v === '') ? null : num(v, min, max, name);
  const id = v => { if (typeof v !== 'string' || !ID.test(v)) fail('Bad id'); return v; };
  const ym = v => { if (typeof v !== 'string' || !YM.test(v)) fail('Bad month'); return v; };
  const date = (v, name) => { if (!realDate(v)) fail((name || 'Date') + ' is not a valid date'); return v; };
  const optDate = (v, name) => (v === null || v === undefined || v === '') ? '' : date(v, name);
  const MAXAMT = 1e9;

  function cleanRate(x) {
    if (!x || typeof x !== 'object') fail('Rate details are missing');
    if (!BASES.includes(x.basis)) fail('Choose per hour, per day or per month');
    const r = { k: id(x.k), from: date(x.from, 'Start date'), amt: num(x.amt, 0.01, MAXAMT, 'Rate amount'), basis: x.basis,
      hpd: optNum(x.hpd, 0.5, 24, 'Hours per day'), wdays: optNum(x.wdays, 1, 31, 'Working days'), note: str(x.note, 80, 'Note') };
    if (r.basis !== 'hour' && !r.hpd) fail('Hours per day is required for a day or month rate');
    if (r.basis === 'month' && !r.wdays) fail('Working days a month is required for a monthly rate');
    if (r.basis === 'month' && !Number.isInteger(r.wdays)) fail('Working days must be a whole number');
    if (r.basis !== 'month') r.wdays = null;
    return r;
  }
  function cleanProfile(f, prev) {
    const e = Object.assign({}, prev || {});
    const has = k => Object.prototype.hasOwnProperty.call(f, k);
    if (has('name') || !prev) e.name = str(f.name, 60, 'Name', true);
    for (const [k, max, n] of [['code', 20, 'Employee code'], ['phone', 20, 'Phone'], ['desc', 80, 'Work'], ['bank', 80, 'Bank or UPI'], ['addr', 160, 'Address']]) if (has(k) || !prev) e[k] = str(f[k], max, n);
    if (has('joined') || !prev) e.joined = optDate(f.joined, 'Joining date');
    if (has('active') || !prev) e.active = has('active') ? !!f.active : true;
    if (has('left') || !prev) e.left = optDate(f.left, 'Leaving date');
    return e;
  }
  function dayVal(v) {
    if (v === null || v === undefined || v === '' || v === 0) return null;
    if (MARKS.includes(v)) return v;
    return num(v, 0.5, 24, 'Hours');
  }
  function cleanSal(v) {
    if (v === null) return null;
    if (!v || typeof v !== 'object') fail('Bad salary');
    return {
      amt: num(v.amt, 0, MAXAMT, 'Amount'), date: date(v.date, 'Date paid'), note: str(v.note, 120, 'Note'),
      hours: num(v.hours || 0, 0, 744, 'Hours'), gross: num(v.gross || 0, 0, MAXAMT, 'Gross'), bonus: num(v.bonus || 0, 0, MAXAMT, 'Bonus'),
      ded: num(v.ded || 0, 0, MAXAMT, 'Deductions'), adv: num(v.adv || 0, 0, MAXAMT, 'Advance'), net: num(v.net || 0, -MAXAMT, MAXAMT, 'Net'),
      terms: str(v.terms, 300, 'Terms')
    };
  }
  function cleanSettings(f) {
    const cur = str(f.cur || 'INR', 3, 'Currency', true).toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) fail('Currency must be a 3-letter code like INR');
    return { company: str(f.company, 80, 'Company name', true), cur, addr: str(f.addr, 160, 'Address') };
  }

  function emptyState() { return { v: 2, settings: { company: 'MGN Harsha', cur: 'INR', addr: '' }, emps: {}, months: {} }; }
  function slot(s, i, m) {
    if (!s.months[m]) s.months[m] = {};
    if (!s.months[m][i]) s.months[m][i] = emptyRec();
    return s.months[m][i];
  }
  function tidy(s, i, m) {
    const r = s.months[m] && s.months[m][i];
    if (r && !Object.keys(r.days).length && r.total === null && !r.adv.length && !r.adj.length && !r.noAdv && !r.sal) delete s.months[m][i];
    if (s.months[m] && !Object.keys(s.months[m]).length) delete s.months[m];
  }
  const needEmp = (s, i) => { if (!s.emps[id(i)]) fail('That employee no longer exists'); return i; };
  const locked = (s, i, m) => { const r = s.months[m] && s.months[m][i]; if (r && r.sal) fail(`Salary for ${m} is already recorded. Remove that salary record first to change it.`); };
  /* months with a recorded salary that a rate change starting at `from` would affect */
  const paidFrom = (s, i, from) => Object.keys(s.months).filter(m => s.months[m][i] && s.months[m][i].sal && m >= from.slice(0, 7)).sort();

  /* Apply one change. Mutates s. Throws {bad:true} with a readable message on invalid input. */
  function apply(s, op) {
    if (!op || typeof op !== 'object') fail('Bad change');
    switch (op.t) {
      case 'emp': { // create (needs f.rate) or edit profile fields
        const i = id(op.id), f = op.f || {}, prev = s.emps[i];
        const e = cleanProfile(f, prev);
        e.id = i;
        if (!prev) {
          if (!f.rate || typeof f.rate !== 'object') fail('Rate details are missing');
          e.rates = [cleanRate(Object.assign({}, f.rate, { from: f.rate.from || e.joined }))];
        }
        const dup = Object.values(s.emps).find(x => x.id !== i && x.name.toLowerCase() === e.name.toLowerCase());
        if (dup) fail(`${e.name} is already on the list`);
        if (e.code) { const dc = Object.values(s.emps).find(x => x.id !== i && x.code && x.code.toLowerCase() === e.code.toLowerCase()); if (dc) fail(`Code ${e.code} is already used by ${dc.name}`); }
        if (e.active) e.left = '';
        s.emps[i] = e; break;
      }
      case 'rate': { // add or replace a dated rate entry (increment)
        const i = needEmp(s, op.id), x = cleanRate(op.e), e = s.emps[i];
        const old = e.rates.find(r => r.k === x.k);
        const from = old && old.from < x.from ? old.from : x.from;
        const paid = paidFrom(s, i, from);
        if (paid.length) fail(`Salary for ${paid[paid.length - 1]} is already recorded, so this rate change must start after that month.`);
        if (e.rates.some(r => r.k !== x.k && r.from === x.from)) fail('There is already a rate starting on that date. Edit that one instead.');
        e.rates = e.rates.filter(r => r.k !== x.k).concat(x).sort((a, b) => a.from.localeCompare(b.from));
        break;
      }
      case 'rateDel': {
        const i = needEmp(s, op.id), e = s.emps[i], x = e.rates.find(r => r.k === op.k);
        if (!x) fail('That rate entry no longer exists');
        if (e.rates.length < 2) fail('A person needs at least one rate');
        const paid = paidFrom(s, i, x.from);
        if (paid.length) fail(`Salary for ${paid[paid.length - 1]} is already recorded with this rate.`);
        e.rates = e.rates.filter(r => r.k !== op.k); break;
      }
      case 'empDel': {
        const i = needEmp(s, op.id);
        delete s.emps[i];
        for (const m of Object.keys(s.months)) { delete s.months[m][i]; if (!Object.keys(s.months[m]).length) delete s.months[m]; }
        break;
      }
      case 'day': {
        const i = needEmp(s, op.id), m = ym(op.ym), d = int(op.d, 1, daysIn(m), 'Day');
        locked(s, i, m);
        const v = dayVal(op.v), r = slot(s, i, m);
        if (v === null) delete r.days[d]; else r.days[d] = v;
        tidy(s, i, m); break;
      }
      case 'days': { // several people, one day (quick log "mark all")
        const m = ym(op.ym), d = int(op.d, 1, daysIn(m), 'Day');
        if (!Array.isArray(op.list) || op.list.length > 2000) fail('Bad list');
        const clean = op.list.map(p => { if (!Array.isArray(p)) fail('Bad list'); return [needEmp(s, p[0]), dayVal(p[1])]; });
        for (const [i] of clean) locked(s, i, m);
        for (const [i, v] of clean) { const r = slot(s, i, m); if (v === null) delete r.days[d]; else r.days[d] = v; tidy(s, i, m); }
        break;
      }
      case 'total': {
        const i = needEmp(s, op.id), m = ym(op.ym);
        locked(s, i, m);
        const r = slot(s, i, m); r.total = optNum(op.v, 0, 744, 'Total hours'); tidy(s, i, m); break;
      }
      case 'adv': {
        const i = needEmp(s, op.id), m = ym(op.ym), x = op.e || {};
        const e = { k: id(x.k), amt: num(x.amt, 0.01, MAXAMT, 'Advance amount'), date: date(x.date, 'Date'), note: str(x.note, 120, 'Note') };
        locked(s, i, m);
        const r = slot(s, i, m);
        r.adv = r.adv.filter(a => a.k !== e.k).concat(e).sort((a, b) => a.date.localeCompare(b.date));
        r.noAdv = false; break;
      }
      case 'advDel': {
        const i = needEmp(s, op.id), m = ym(op.ym);
        locked(s, i, m);
        const r = slot(s, i, m); r.adv = r.adv.filter(a => a.k !== op.k); tidy(s, i, m); break;
      }
      case 'adj': {
        const i = needEmp(s, op.id), m = ym(op.ym), x = op.e || {};
        if (!['add', 'ded'].includes(x.kind)) fail('Choose bonus or deduction');
        const e = { k: id(x.k), kind: x.kind, amt: num(x.amt, 0.01, MAXAMT, 'Amount'), label: str(x.label, 60, 'Reason', true) };
        locked(s, i, m);
        const r = slot(s, i, m); r.adj = r.adj.filter(a => a.k !== e.k).concat(e); break;
      }
      case 'adjDel': {
        const i = needEmp(s, op.id), m = ym(op.ym);
        locked(s, i, m);
        const r = slot(s, i, m); r.adj = r.adj.filter(a => a.k !== op.k); tidy(s, i, m); break;
      }
      case 'noAdv': {
        const i = needEmp(s, op.id), m = ym(op.ym);
        const cur = s.months[m] && s.months[m][i];
        if (op.v && cur && cur.adv.length) fail('An advance is already recorded for this month');
        const r = slot(s, i, m); r.noAdv = !!op.v; tidy(s, i, m); break;
      }
      case 'sal': {
        const i = needEmp(s, op.id), m = ym(op.ym);
        const v = cleanSal(op.v);
        const r = slot(s, i, m); r.sal = v; tidy(s, i, m); break;
      }
      case 'set': s.settings = cleanSettings(op.f || {}); break;
      default: fail('Unknown change');
    }
    return s;
  }

  /* Rebuild a whole state from untrusted JSON (restore a backup), validating everything. */
  function sanitize(raw) {
    if (!raw || typeof raw !== 'object' || !raw.emps || typeof raw.emps !== 'object' || !raw.months || typeof raw.months !== 'object') fail('This is not a payroll backup file');
    const s = emptyState();
    s.settings = cleanSettings(Object.assign({}, s.settings, raw.settings || {}));
    for (const [i, e] of Object.entries(raw.emps)) {
      if (!e || typeof e !== 'object') fail('Bad employee entry');
      if (!Array.isArray(e.rates) || !e.rates.length) fail(`${e.name || 'An employee'} has no rate`);
      apply(s, { t: 'emp', id: i, f: Object.assign({}, e, { rate: e.rates[0] }) });
      for (const x of e.rates.slice(1)) apply(s, { t: 'rate', id: i, e: x });
    }
    for (const [m, byEmp] of Object.entries(raw.months)) {
      ym(m);
      for (const [i, r] of Object.entries(byEmp || {})) {
        needEmp(s, i);
        if (!r || typeof r !== 'object') fail('Bad month entry');
        for (const [d, v] of Object.entries(r.days || {})) apply(s, { t: 'day', id: i, ym: m, d: +d, v });
        if (r.total !== null && r.total !== undefined) apply(s, { t: 'total', id: i, ym: m, v: r.total });
        for (const a of r.adv || []) apply(s, { t: 'adv', id: i, ym: m, e: a });
        for (const a of r.adj || []) apply(s, { t: 'adj', id: i, ym: m, e: a });
        if (r.noAdv && !(r.adv || []).length) apply(s, { t: 'noAdv', id: i, ym: m, v: true });
        if (r.sal) apply(s, { t: 'sal', id: i, ym: m, v: r.sal });
      }
    }
    return s;
  }

  function newId() {
    const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; let o = '';
    const g = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : (typeof require === 'function' ? require('crypto').webcrypto : null);
    const c = g ? g.getRandomValues(new Uint8Array(14)) : Array.from({ length: 14 }, () => Math.floor(Math.random() * 256));
    for (const b of c) o += a[b % a.length];
    return o;
  }

  return { pad, r2, ymAdd, daysIn, advDue, salDue, localToday, realDate, hourly, rateOn, monthCalc, rec, terms, pending, ledger, apply, sanitize, emptyState, newId, emptyRec };
});
