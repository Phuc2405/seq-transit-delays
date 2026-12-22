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
import { daysToUse, hoursRead, twoWeeks } from '../lib/history.js';
const at = (d, h) => Date.parse(d + 'T00:00:00+10:00') / 1000 + h * 3600, reads = (d, from, to, step = 310) => { const l = []; for (let t = at(d, from); t <= at(d, to); t += step) l.push(t); return l; };
test('hours of watching do not depend on how often the feed is read', () => {
  assert.equal(Math.round(hoursRead(reads('2026-12-22', 0, 12, 30))), 12); assert.equal(Math.round(hoursRead(reads('2026-12-22', 0, 12, 310))), 12);
  assert.equal(Math.round(hoursRead([...reads('2026-12-22', 0, 6), ...reads('2026-12-22', 12, 18)])), 12);
});
test('days read in part are used until there is a whole one, then only whole weekdays and the day still going on', () => {
  const mon = ['2026-12-21', reads('2026-12-21', 5, 12)], tue = ['2026-12-22', reads('2026-12-22', 0, 24)], wed = ['2026-12-23', reads('2026-12-23', 0, 9)], fri = ['2026-12-25', reads('2026-12-25', 0, 24)], sat = ['2026-12-26', reads('2026-12-26', 0, 9)];
  assert.deepEqual(daysToUse(new Map([mon])), { days: ['2026-12-21'], whole: [], today: false, kind: '' });
  assert.deepEqual(daysToUse(new Map([mon, tue, wed])), { days: ['2026-12-22', '2026-12-23'], whole: ['2026-12-22'], today: true, kind: 'weekday' });
  assert.deepEqual(daysToUse(new Map([mon, tue, fri, sat])), { days: ['2026-12-22', '2026-12-25'], whole: ['2026-12-22', '2026-12-25'], today: false, kind: 'weekday' });
});
test('2 weeks are compared weekday by weekday, and only days read from morning to night', () => {
  const mk = (date, late, watched = 1080) => ({ date, read: { watched }, routes: { 'bus|7': { area: 'brisbane', hours: { 7: { 0: 100 - late, 8: late } } }, 'train|A': { hours: { 7: { 9: 50 } } } } });
  const date = (i) => new Date(Date.parse('2026-12-21T00:00Z') + i * 864e5).toISOString().slice(0, 10), bus = (k) => k.startsWith('bus|');
  const all = Array.from({ length: 14 }, (_, i) => mk(date(i), i < 7 ? 20 : 10, i === 0 ? 693 : 1080)), w = twoWeeks(all, bus);
  assert.equal(w.before.late, 20); assert.equal(w.now.late, 10); assert.equal(w.now.trips, 600);   // Monday is left out on both sides
  assert.deepEqual([w.pairs[0].date, w.pairs[0].was, w.pairs[0].now], ['2026-12-28', '2026-12-21', null]); assert.equal(w.pairs[6].date, '2027-01-03');
  assert.equal(twoWeeks(all.slice(0, 11), bus), null); assert.equal(twoWeeks([], bus), null); assert.equal(twoWeeks(all, (k) => k === 'ferry|X'), null);
});
