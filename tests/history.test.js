import test from 'node:test'; import assert from 'node:assert/strict'; import * as A from '../lib/analyse.js'; import { dayOf, minute, sumUp, watched } from '../lib/history.js';
const stops = { A: ['A st', -27.5, 153.0], B: ['B st', -27.495, 153.0], C: ['C st', -27.49, 153.0], D: ['D st', -27.48, 153.0] }, routes = { '7-1': ['7', 'Seven', 'bus'] };
const T0 = Date.parse('2026-12-21T07:00:00+10:00') / 1000;
const rows = (ends, date = '20261221') => ends.flatMap((arr, i) => ['A', 'B', 'C', 'D'].map((stop, k) => ({ date, trip: date + i, route: '7-1', live: 1, skipped: 0, early: null, lead: 20, seq: k + 1, stop, planned: T0 + i * 60 + k * 60, arr })));
const day = (ends) => dayOf({ date: '2026-12-21', rows: rows(ends), ended: [], polls: [], info: {}, stops, routes });

test('minutes are cut so that "late" and "early" stay exact', () => {
  assert.deepEqual([0, 1, 60, 61, 300, 301, -1, -60, -61, -120].map(minute), [0, 1, 1, 2, 5, 6, -1, -1, -2, -2]);
  const s = sumUp([day([300, 301, -60, -61])]); assert.equal(s.late, 25); assert.equal(s.early, 25); assert.equal(s.trips, 4);
});
test('a week put together from its days gives the shares and the middle value of all its trips', () => {
  let x = 7; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647, week = Array.from({ length: 7 }, (_, d) => Array.from({ length: 40 + 30 * d }, () => Math.round(rnd() * rnd() * 1500 - 200)));
  const all = week.flat().sort((a, b) => a - b), s = sumUp(week.map(day));
  assert.equal(s.trips, all.length); assert.equal(s.late, Math.round(100 * all.filter((v) => v > A.LATE).length / all.length)); assert.equal(s.early, Math.round(100 * all.filter((v) => v < A.EARLY).length / all.length));
  assert.ok(Math.abs(s.middle - A.pct(all, 0.5) / 60) <= 0.6, `${s.middle} against ${A.pct(all, 0.5) / 60}`);
});
test('only trips of that service day count, also when they were saved after midnight', () => {
  const d = dayOf({ date: '2026-12-21', rows: [...rows([400, 0]), ...rows([400, 400, 400], '20261222')], ended: [], polls: [], info: {}, stops, routes });
  assert.deepEqual(sumUp([d]), { trips: 2, late: 50, early: 0, middle: 0 }); assert.deepEqual(d.routes, { 'bus|7': { area: 'brisbane', hours: { 7: { 0: 1, 7: 1 } } } });
});
test('the watched minutes leave out what lies between 2 readings more than 15 minutes apart', () => {
  const at = (h) => Date.parse('2026-12-21T00:00:00+10:00') / 1000 + h * 3600, every = (from, to, step) => Array.from({ length: Math.round((to - from) * 3600 / step) + 1 }, (_, i) => at(from) + i * step);
  assert.equal(watched('2026-12-21', every(0, 24, 310)), 1080); assert.equal(watched('2026-12-21', [...every(4, 9, 300), ...every(15, 24, 300)]), 720);
});
