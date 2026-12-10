'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/calc.js');

const R = (o) => Object.assign({ k: 'rate' + Math.random().toString(36).slice(2, 8), from: '2026-01-01', basis: 'day', amt: 800, hpd: 8, wdays: null, note: '' }, o);
function setup() {
  const s = C.emptyState();
  C.apply(s, { t: 'emp', id: 'emp0001', f: { name: 'Ravi', desc: 'Machine operator', joined: '2026-01-01', rate: R({ k: 'r0001' }) } });
  return s;
}

test('hourly rate from hire terms', () => {
  assert.equal(C.hourly({ basis: 'hour', amt: 120 }), 120);
  assert.equal(C.hourly({ basis: 'day', amt: 800, hpd: 8 }), 100);
  assert.equal(C.hourly({ basis: 'day', amt: 600, hpd: 4 }), 150); // part-timer
  assert.equal(C.hourly({ basis: 'month', amt: 26000, hpd: 10, wdays: 26 }), 100);
  assert.equal(C.hourly({ basis: 'month', amt: 26000, hpd: 10, wdays: null }), 0);
});

test('8, 10 and 12 hour duties all pay the same hourly rate', () => {
  const s = setup();
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 8 });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 2, v: 10 });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 3, v: 12 });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 4, v: 'A' });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 5, v: 'L' });
  const c = C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11');
  assert.equal(c.hours, 30); assert.equal(c.gross, 3000); assert.equal(c.worked, 3);
  assert.equal(c.absent, 1); assert.equal(c.leave, 1);
  assert.deepEqual(c.cnt, { 8: 1, 10: 1, 12: 1, o: 0 });
});

test('salary = gross + bonus - deductions - advances', () => {
  const s = setup();
  C.apply(s, { t: 'total', id: 'emp0001', ym: '2026-11', v: 260 });
  C.apply(s, { t: 'adv', id: 'emp0001', ym: '2026-11', e: { k: 'adv001', amt: 8000, date: '2026-11-25' } });
  C.apply(s, { t: 'adv', id: 'emp0001', ym: '2026-11', e: { k: 'adv002', amt: 500, date: '2026-11-12', note: 'medical' } });
  C.apply(s, { t: 'adj', id: 'emp0001', ym: '2026-11', e: { k: 'adj001', kind: 'add', amt: 1000, label: 'Diwali bonus' } });
  C.apply(s, { t: 'adj', id: 'emp0001', ym: '2026-11', e: { k: 'adj002', kind: 'ded', amt: 200, label: 'Canteen' } });
  const c = C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11');
  assert.equal(c.gross, 26000); assert.equal(c.adv, 8500); assert.equal(c.bonus, 1000); assert.equal(c.ded, 200);
  assert.equal(c.net, 18300);
  assert.deepEqual(s.months['2026-11'].emp0001.adv.map(a => a.k), ['adv002', 'adv001']); // sorted by date
});

test('increment mid-month: register days use the rate of their own date', () => {
  const s = setup();
  C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0002', from: '2026-11-16', amt: 960 }) }); // 120/hr from 16th
  for (let d = 1; d <= 30; d++) C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d, v: 8 });
  const c = C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11');
  // 15 days x 8 x 100 + 15 days x 8 x 120
  assert.equal(c.gross, 12000 + 14400);
  assert.equal(c.lines.length, 2);
  assert.equal(c.rate, 120);
  // October is untouched by the increment
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-10', d: 5, v: 8 });
  assert.equal(C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-10'), '2026-10').gross, 800);
});

test('increment mid-month with a typed total shares hours by calendar days', () => {
  const s = setup();
  C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0002', from: '2026-11-16', amt: 960 }) });
  C.apply(s, { t: 'total', id: 'emp0001', ym: '2026-11', v: 240 });
  const c = C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11');
  assert.equal(c.hours, 240);
  assert.equal(c.gross, 120 * 100 + 120 * 120);
});

test('typed total overrides register sum; null goes back to register', () => {
  const s = setup();
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 8 });
  C.apply(s, { t: 'total', id: 'emp0001', ym: '2026-11', v: 100 });
  assert.equal(C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11').hours, 100);
  C.apply(s, { t: 'total', id: 'emp0001', ym: '2026-11', v: null });
  assert.equal(C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11').hours, 8);
});

test('recorded salary locks the month and rates covering it', () => {
  const s = setup();
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 8 });
  C.apply(s, { t: 'sal', id: 'emp0001', ym: '2026-11', v: { amt: 800, date: '2026-12-10' } });
  assert.throws(() => C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 2, v: 8 }), /already recorded/);
  assert.throws(() => C.apply(s, { t: 'adv', id: 'emp0001', ym: '2026-11', e: { k: 'adv001', amt: 5, date: '2026-11-25' } }), /already recorded/);
  assert.throws(() => C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0009', from: '2026-11-20', amt: 900 }) }), /already recorded/);
  C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0009', from: '2026-12-01', amt: 900 }) }); // after: fine
  assert.throws(() => C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0009', from: '2026-11-01', amt: 900 }) }), /already recorded/); // moving it back into paid month
  C.apply(s, { t: 'sal', id: 'emp0001', ym: '2026-11', v: null }); // unlock
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 2, v: 8 });
});

test('validation rejects bad input with readable messages', () => {
  const s = setup();
  const bad = [
    [{ t: 'day', id: 'emp0001', ym: '2026-11', d: 31, v: 8 }, /Day/],
    [{ t: 'day', id: 'emp0001', ym: '2026-02', d: 29, v: 8 }, /Day/],
    [{ t: 'day', id: 'emp0001', ym: '2026-11', d: 1.5, v: 8 }, /whole/],
    [{ t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 25 }, /Hours/],
    [{ t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 'X' }, /Hours/],
    [{ t: 'day', id: 'nobody00', ym: '2026-11', d: 1, v: 8 }, /no longer exists/],
    [{ t: 'adv', id: 'emp0001', ym: '2026-11', e: { k: 'a00001', amt: -5, date: '2026-11-25' } }, /Advance amount/],
    [{ t: 'adv', id: 'emp0001', ym: '2026-11', e: { k: 'a00001', amt: 5, date: '2026-02-30' } }, /valid date/],
    [{ t: 'emp', id: 'emp0002', f: { name: 'ravi', rate: R({ k: 'r0003' }) } }, /already on the list/],
    [{ t: 'emp', id: 'emp0002', f: { name: 'Sita', rate: R({ k: 'r0003', basis: 'month', amt: 9000, hpd: 4 }) } }, /Working days/],
    [{ t: 'emp', id: 'emp0002', f: { name: 'Sita', rate: R({ k: 'r0003', basis: 'day', hpd: null }) } }, /Hours per day/],
    [{ t: 'emp', id: 'emp0002', f: { name: '  ' , rate: R({ k: 'r0003' }) } }, /Name is required/],
    [{ t: 'rate', id: 'emp0001', e: R({ k: 'r0004', from: '2026-01-01' }) }, /already a rate/],
    [{ t: 'rateDel', id: 'emp0001', k: 'r0001' }, /at least one/],
    [{ t: 'bogus' }, /Unknown/],
    [{ t: 'set', f: { company: 'X', cur: 'RUPEES' } }, /Currency/],
  ];
  for (const [op, re] of bad) {
    const before = JSON.stringify(s);
    assert.throws(() => C.apply(s, op), re, JSON.stringify(op));
    assert.equal(JSON.stringify(s), before, 'state unchanged after ' + op.t);
  }
});

test('pending: advance for this month, salary for past months', () => {
  const s = setup();
  C.apply(s, { t: 'emp', id: 'emp0002', f: { name: 'Sita', rate: R({ k: 'r0003', basis: 'hour', amt: 90 }) } });
  C.apply(s, { t: 'emp', id: 'emp0003', f: { name: 'Gone', active: false, left: '2026-10-31', rate: R({ k: 'r0005' }) } });
  C.apply(s, { t: 'emp', id: 'emp0004', f: { name: 'Future', joined: '2027-01-05', rate: R({ k: 'r0006', from: '2027-01-05' }) } });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 3, v: 8 });
  C.apply(s, { t: 'day', id: 'emp0002', ym: '2026-11', d: 3, v: 8 });
  C.apply(s, { t: 'sal', id: 'emp0002', ym: '2026-11', v: { amt: 720, date: '2026-12-10' } });
  C.apply(s, { t: 'noAdv', id: 'emp0002', ym: '2026-12', v: true });
  const p = C.pending(s, '2026-12-10');
  assert.deepEqual(p.map(x => x.t + ':' + x.id + ':' + x.ym), ['sal:emp0001:2026-11', 'adv:emp0001:2026-12']);
  assert.equal(p[0].amt, 800);
});

test('ledger lists months, increments, advances and salaries', () => {
  const s = setup();
  C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0002', from: '2026-11-01', amt: 880, note: 'Yearly increment' }) });
  C.apply(s, { t: 'total', id: 'emp0001', ym: '2026-10', v: 200 });
  C.apply(s, { t: 'adv', id: 'emp0001', ym: '2026-10', e: { k: 'adv001', amt: 5000, date: '2026-10-25' } });
  C.apply(s, { t: 'sal', id: 'emp0001', ym: '2026-10', v: { amt: 15000, date: '2026-11-10' } });
  const L = C.ledger(s, 'emp0001');
  assert.equal(L.months.length, 1);
  assert.equal(L.months[0].gross, 20000);
  assert.deepEqual(L.events.map(e => e.kind), ['sal', 'inc', 'adv', 'join']);
  assert.deepEqual(L.tot, { hours: 200, gross: 20000, adv: 5000, paid: 15000 });
});

test('delete employee removes their records; empty records are tidied', () => {
  const s = setup();
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 8 });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: null });
  assert.deepEqual(s.months, {});
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 8 });
  C.apply(s, { t: 'empDel', id: 'emp0001' });
  assert.deepEqual(s.emps, {}); assert.deepEqual(s.months, {});
});

test('bulk day marking', () => {
  const s = setup();
  C.apply(s, { t: 'emp', id: 'emp0002', f: { name: 'Sita', rate: R({ k: 'r0003' }) } });
  C.apply(s, { t: 'days', ym: '2026-12', d: 10, list: [['emp0001', 12], ['emp0002', 'A']] });
  assert.equal(s.months['2026-12'].emp0001.days[10], 12);
  assert.equal(s.months['2026-12'].emp0002.days[10], 'A');
});

test('backup round trip through sanitize, and junk rejected', () => {
  const s = setup();
  C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0002', from: '2026-12-01', amt: 900 }) });
  C.apply(s, { t: 'day', id: 'emp0001', ym: '2026-11', d: 1, v: 8 });
  C.apply(s, { t: 'adv', id: 'emp0001', ym: '2026-11', e: { k: 'adv001', amt: 100, date: '2026-11-25' } });
  C.apply(s, { t: 'sal', id: 'emp0001', ym: '2026-11', v: { amt: 700, date: '2026-12-10', net: 700 } });
  C.apply(s, { t: 'noAdv', id: 'emp0001', ym: '2026-12', v: true });
  const back = C.sanitize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back, s);
  assert.throws(() => C.sanitize({}), /not a payroll backup/);
  assert.throws(() => C.sanitize({ emps: { x: { name: 'a' } }, months: {} }), /no rate/);
  assert.throws(() => C.sanitize({ emps: {}, months: { '2026-13': {} } }), /Bad month/);
});

test('money rounding stays at 2 decimals', () => {
  const s = setup();
  C.apply(s, { t: 'rate', id: 'emp0001', e: R({ k: 'r0002', from: '2026-11-01', basis: 'month', amt: 15000, hpd: 9, wdays: 26 }) });
  C.apply(s, { t: 'total', id: 'emp0001', ym: '2026-11', v: 7.5 });
  const c = C.monthCalc(s.emps.emp0001, C.rec(s, 'emp0001', '2026-11'), '2026-11');
  assert.equal(c.gross, Math.round(7.5 * 15000 / 234 * 100) / 100);
});
