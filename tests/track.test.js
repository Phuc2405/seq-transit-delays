import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Tracker, parseTrips, parseTracked } from '../lib/track.js';

const trip = (stops, more = {}) => ({ id: 'T1', date: '20261221', start: '07:00:00', route: '111-1', state: 0, vehicle: 'V', stops, ...more });
const stop = (seq, time, arr, dep = arr) => ({ seq, stop: 'S' + seq, skipped: false, time, arr, dep });
const on = new Set(['T1']);

test('a stop is saved once, with its last value, when the bus has passed it', () => {
  const k = new Tracker();
  assert.equal(k.update([trip([stop(1, 1020, 60), stop(2, 1200, 60)])], on, 1000).stops.length, 0);
  assert.equal(k.update([trip([stop(1, 1035, 75, 95), stop(2, 1220, 80)])], on, 1030).stops.length, 0);
  const { stops } = k.update([trip([stop(2, 1225, 85)])], on, 1060);
  assert.equal(stops.length, 1);
  assert.deepEqual([stops[0].arr, stops[0].dep, stops[0].planned, stops[0].live], [75, 95, 960, 1]);
  assert.equal(k.update([trip([stop(2, 1225, 85)])], on, 1090).stops.length, 0);
});
test('a trip that vanishes halfway does not invent the stops it never reached', () => {
  const k = new Tracker();
  k.update([trip([stop(1, 1010, 0), stop(2, 1600, 0)])], on, 1000);
  const { stops, ended } = k.update([], on, 1030);
  assert.deepEqual(stops.map((s) => s.seq), [1]);
  assert.equal(ended[0].passed, 1);
});
test('a gap while the computer slept is not counted as an observation', () => {
  const k = new Tracker();
  k.update([trip([stop(1, 1900, 0), stop(2, 5000, 0)])], on, 1000);
  assert.equal(k.update([trip([stop(2, 5000, 0)])], on, 4000).stops.length, 0);
});
test('a trip without a vehicle is marked: its numbers are a forecast, not something seen', () => {
  const k = new Tracker();
  k.update([trip([stop(1, 1010, 0)])], new Set(), 1000);
  const { stops, ended } = k.update([], new Set(), 1030);
  assert.equal(stops[0].live, 0); assert.equal(ended[0].live, 0);
});
test('the promise made about 10 minutes before is kept next to what happened', () => {
  const k = new Tracker();
  k.update([trip([stop(1, 1590, 30)])], on, 1000);
  k.update([trip([stop(1, 1800, 240)])], on, 1790);
  assert.deepEqual([k.update([], on, 1820).stops[0]].map((s) => [s.early, s.arr])[0], [30, 240]);
});
test('a stop value of exactly on time is kept as 0, not as missing', () => {
  const k = new Tracker(); k.update([trip([stop(1, 1010, 0)])], on, 1000);
  assert.equal(k.update([], on, 1030).stops[0].arr, 0);
});
test('the saved sample of the real feed can be read', () => {
  const f = (n) => fs.readFileSync(new URL(`./sample/${n}.pb`, import.meta.url));
  const { time, trips } = parseTrips(f('tu')), v = parseTracked(f('vp'));
  assert.ok(time > 1.79e9); assert.equal(trips.length, 242); assert.ok(v.size > 100); assert.ok(trips.some((t) => t.stops.length > 5));
});

test('a reader that does not stay running: state saved and read back gives the same rows', () => {
  const trip = (stops) => [{ id: 'T1', date: '20261222', start: '08:00:00', route: 'R', state: 0, vehicle: 'V', stops }];
  const s = (seq, time, arr = 0) => ({ seq, stop: 'S' + seq, skipped: false, time, arr, dep: arr });
  const a = new Tracker(); a.update(trip([s(1, 1050), s(2, 1400)]), new Set(['T1']), 1000);
  const b = Tracker.from(JSON.parse(JSON.stringify({ tracker: a })).tracker);
  const out = b.update(trip([s(2, 1400)]), new Set(['T1']), 1030);
  assert.deepEqual(out.stops.map((x) => [x.seq, x.lead]), [[1, 50]]);
});

test('a look every 5 minutes: a stop due before the next look counts as a forecast, one due much later is left out', () => {
  const trip = (stops) => [{ id: 'T1', date: '20261222', start: '08:00:00', route: 'R', state: 0, vehicle: 'V', stops }];
  const s = (seq, time) => ({ seq, stop: 'S' + seq, skipped: false, time, arr: 0, dep: 0 });
  const every30 = new Tracker(); every30.update(trip([s(1, 1200), s(2, 2000)]), new Set(), 1000);
  assert.equal(every30.update(trip([s(2, 2000)]), new Set(), 1030).stops.length, 0, 'at 30 seconds a stop 200 s away that is gone is not an observation');
  const every5 = new Tracker(); every5.update(trip([s(1, 1200), s(2, 1700), s(3, 2400)]), new Set(), 1000);
  const out = every5.update(trip([s(3, 2400)]), new Set(), 1300, 300);
  assert.deepEqual(out.stops.map((x) => [x.seq, x.lead]), [[1, 200]], 'due 200 s after the last look: kept as a forecast; due 700 s after: left out');
  const late = new Tracker(); late.update(trip([s(1, 1900), s(2, 5000)]), new Set(), 1000);
  assert.equal(late.update(trip([s(2, 5000)]), new Set(), 4600, 3600).stops.length, 1, 'after an hour away the limit stays at 16 minutes');
});
