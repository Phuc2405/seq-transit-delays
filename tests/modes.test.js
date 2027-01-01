// Trains, ferries and trams: lost time in 2 parts (standing at a station, moving to the next). Buses keep their own measure. Areas for buses.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import * as A from '../lib/analyse.js'; import allStops from '../lib/stops.js'; import allRoutes from '../lib/routes.js';
const stops = { A: ['A station, platform 1', -27.5, 153.0], B: ['B station, platform 1', -27.49, 153.0] };
const T0 = 1797800000;
// each train: [comes in at A, leaves A, comes in at B], in seconds against the timetable (which gives one time per station)
const trains = (list) => A.tripsOf(list.flatMap(([inA, outA, inB], i) => { const p = T0 + i * 600, b = { date: 'd', trip: 't' + i, route: 'r', live: 1, skipped: 0, early: null };
  return [{ ...b, seq: 1, stop: 'A', planned: p, arr: inA, dep: outA }, { ...b, seq: 2, stop: 'B', planned: p + 300, arr: inB, dep: inB + 30 }]; }));
const usual = [0, 30, 30], seven = Array(7).fill(usual);

test('a train that stands too long at a station loses that time standing, not moving', () => {
  const l = A.linksOf(trains([...seven, [0, 150, 150]]), true).get('A>B'), slow = l.seen.at(-1);
  assert.equal(l.dwell, 30);                       // the stop that is usual at A
  assert.equal(slow.stand, 120); assert.equal(slow.move, 0); assert.equal(l.lost, 120);
});
test('a train that runs slowly between 2 stations loses that time moving', () => {
  const slow = A.linksOf(trains([...seven, [0, 30, 100]]), true).get('A>B').seen.at(-1);
  assert.equal(slow.stand, 0); assert.equal(slow.move, 70);
});
test('a train that comes in early and waits for its time loses nothing', () => {
  const early = A.linksOf(trains([...seven, [-120, 0, 0]]), true).get('A>B').seen.at(-1);
  assert.equal(early.stand, 0); assert.equal(early.move, 0);
});
test('the usual stop at a station is never counted as lost time', () => assert.equal(A.linksOf(trains([...seven, usual]), true).get('A>B').lost, 0));
test('buses keep their measure: the run between 2 stops against a good run, whatever the departure says', () => {
  const l = A.linksOf(trains([...seven, [0, 150, 150]])).get('A>B');   // not split
  assert.equal(l.dwell, undefined); assert.equal(l.seen.at(-1).lost, 120); assert.equal(l.seen.at(-1).stand, 0);
});
test('the card of a piece says which share was lost standing, and where', () => {
  const links = A.linksOf(trains([...seven, [0, 150, 150], [0, 30, 100], [0, 30, 100]]), true), s = A.sectionsOf(links, stops)[0], rep = A.sectionReport(s, stops, { r: ['R1'] });
  assert.equal(rep.parts.at, 'A station'); assert.equal(rep.parts.stand, Math.round(100 * 120 / 260)); assert.equal(rep.parts.standTypical, 0);
  assert.equal(A.sectionReport(A.sectionsOf(A.linksOf(trains([...seven, [0, 150, 150]])), stops)[0], stops, { r: ['R1'] }).parts, undefined);   // a bus piece has no parts
});
test('a place belongs to Brisbane near the city centre, and to the nearest centre further out', () => {
  assert.equal(A.areaOf(A.CITY), 'brisbane'); assert.equal(A.areaOf([-27.5615, 153.0815]), 'brisbane');   // Upper Mt Gravatt
  assert.equal(A.areaOf([-27.9673, 153.4146]), 'gold-coast'); assert.equal(A.areaOf([-26.65, 153.09]), 'sunshine-coast');
  assert.equal(A.areaOf([-27.615, 152.76]), 'ipswich'); assert.equal(A.areaOf([-27.64, 153.11]), 'logan'); assert.equal(A.areaOf([-27.2, 153.0]), 'moreton-bay');
});
test('the page swaps whole words only, so place names keep their spelling', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), re = new RegExp(src.match(/const WORD = \/(.+)\/g;/)[1].replace('\\u2060?', ''), 'g');
  const swap = { bus: 'train', buses: 'trains', Bus: 'Train', Buses: 'Trains', road: 'track', roads: 'tracks', stop: 'station', stops: 'stations', Stop: 'Station', Stops: 'Stations' }, say = (s) => s.replace(re, (m) => swap[m]);
  assert.equal(say('Buses pass 2 stops on this road'), 'Trains pass 2 stations on this track');
  assert.equal(say('Roma Street busway to Park Road station'), 'Roma Street busway to Park Road station');   // "busway" and "Road" stay
});
test('the collector reads the feed of all kinds of vehicle, and the timetable builder keeps all of them', () => {
  assert.match(fs.readFileSync(new URL('../scripts/collect.mjs', import.meta.url), 'utf8'), /feed\('TripUpdates'\), feed\('VehiclePositions'\)/);
  assert.doesNotMatch(fs.readFileSync(new URL('../scripts/build_schedule.py', import.meta.url), 'utf8'), /== 'bus'\}/);
});
import * as P from '../public/plan.js';
test('A to B with a change works on a part of the pattern list, where a pattern does not sit at its own number', () => {
  const S = { a1: ['Start', -27.5, 153.0], m: ['Middle', -27.49, 153.0], x1: ['Across from Middle', -27.49, 153.001], b1: ['End', -27.48, 153.0] };
  const part = [{ n: 7, short: '10', ids: ['a1', 'm'], t: [0, 300] }, { n: 12, short: '20', ids: ['x1', 'b1'], t: [0, 600] }];   // the patterns of one kind of vehicle only
  const c = P.changes([-27.5001, 153.0], [-27.4801, 153.0], part, S);
  assert.equal(c.length, 1); assert.deepEqual(c[0].legs.map((l) => l.pat), [7, 12]); assert.deepEqual(c[0].legs[1].any.map((l) => l.pat), [12]);
});

// ---- catching one bus at one stop
const AM = T0, PM = T0 + 9 * 3600;   // 06:53 and 15:53 in Brisbane
const run = (b, late) => ({ b, p: [0, 300, 600], d: late });   // 3 stops, planned 5 minutes apart; late = seconds late at each
test('the typical bus of one time of day uses only the runs of that time of day', () => {
  const runs = [...Array(5).fill(0).map((_, i) => run(AM + i * 600, [0, 60, 120])), ...Array(5).fill(0).map((_, i) => run(PM + i * 600, [0, 300, 600]))];
  const am = P.typical(runs, 0, 'am'), pm = P.typical(runs, 0, 'pm');
  assert.equal(am.n, 5); assert.deepEqual(am.stops[2], [2, 2, 2, 5]); assert.deepEqual(pm.stops[2], [10, 10, 10, 5]);
  assert.equal(P.typical(runs, 0, 'eve').stops[2], null);   // nothing seen then: no guess
});
test('on time at a stop: not over 5 minutes late and not over 1 minute early, at this time of day', () => {
  const lates = [0, 30, 60, 120, 200, 400, 500, -90, -120, 10], runs = lates.map((l, i) => run(AM + i * 600, [0, l, l]));
  const c = P.catchAt(runs, 1, 'am');
  assert.equal(c.n, 10); assert.equal(c.late, 20); assert.equal(c.early, 20); assert.equal(c.ok, 60); assert.equal(c.wide, false);
  assert.equal(P.catchAt(runs, 1, 'pm').wide, true);   // too few in the afternoon: the whole day is used, and said
  assert.equal(P.catchAt(runs.slice(0, 3), 1, 'am'), null);
});
test('the timetable at a stop is read from the watched runs, and the next times run into tomorrow', () => {
  const runs = [run(AM, [0, 0, 0]), run(AM + 86400, [0, 0, 0]), run(AM + 1800, [0, 0, 0])], tt = P.timetable(runs, 1);
  assert.equal(tt.length, 2);   // the same planned time on 2 days is one line of the timetable
  assert.deepEqual(P.nextPlanned(tt, AM + 400, 3), [AM + 1800 + 300, AM + 86400 + 300, AM + 86400 + 1800 + 300]);
});
test('a bus on the road now is expected at my stop by the timetable from its next stop, plus what buses that late did after it', () => {
  const runs = Array(8).fill(0).map((_, i) => run(AM + i * 600, [0, 240, 180]));   // buses 4 minutes late at stop 1 win 1 minute back by stop 2
  const now = AM + 5000, a = P.arrivals(runs, [0, 300, 600], [{ k: 1, late: 240, due: now + 120 }, { k: 2, late: 0, due: now + 30 }, { k: 1, late: 0, due: null }], 2, now);
  assert.equal(a.length, 2);
  assert.deepEqual(a[0], { eta: now + 30, plan: now + 30, late: 0, chance: null, away: 0 });   // its next stop is my stop: the time of the feed itself
  assert.equal(a[1].plan, now + 120 - 240 + 300); assert.equal(a[1].late, 3); assert.equal(a[1].eta, a[1].plan + 180); assert.equal(a[1].away, 1); assert.equal(a[1].chance, 0);
});

test('the word swap leaves every stop name of the network as it is', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), re = new RegExp(src.match(/const WORD = \/(.+)\/g;/)[1].replace('\\u2060?', ''), 'g');
  for (const n of ['Elizabeth Street Stop 82', 'Gladstone Rd at Gair Park, stop 17', 'Capalaba bus station, stop A', 'Creek Rd at Carina Bus Depot', 'Eight Mile Plains routing stop', 'Old Cleveland Road']) assert.equal(n.replace(re, 'X'), n);
  // sentences are still swapped
  assert.equal('3 stops, a bus about every 15 min. Next stop Cultural Centre station'.replace(re, 'X'), '3 X, a X about every 15 min. Next X Cultural Centre station');
  // every stop name of the whole timetable, and the names of the routes that are not buses (only those views swap words)
  const hit = (n) => n.replace(re, 'X') !== n;
  assert.deepEqual(Object.values(allStops).map((x) => x[0]).filter(hit), []);
  assert.deepEqual(Object.values(allRoutes).filter((x) => x[2] !== 'bus').map((x) => x[1]).filter(hit), []);
});

test('arrive by: the latest departure that is in time 9 times out of 10, and later ones with their share', async () => {
  const { arriveBy, chain } = await import('../public/plan.js');
  // departures every 15 min from 7:00 to 8:00; the ride took 20 min 8 times out of 10 and 30 min 2 times out of 10
  const obs = []; for (let s = 7 * 3600; s <= 8 * 3600; s += 900) for (let i = 0; i < 10; i++) obs.push([s, i < 8 ? 20 : 30]);
  const out = arriveBy(obs, 5, 2, 7 * 3600 + 58 * 60);   // be there by 7:58, 5 min walk to the stop, 2 min walk at the end
  assert.deepEqual(out.map((x) => [x.start / 60, x.sure]), [[7 * 60 + 30, 80], [7 * 60 + 15, 100]]);   // the 7:45 cannot make it (11 min left), the 7:30 makes it 8 times in 10 (26 min left), the 7:15 always
  assert.equal(out[1].leave, 7 * 3600 + 15 * 60 - 5 * 60);
  assert.deepEqual(arriveBy(obs, 5, 2, 6 * 3600), []);   // nothing runs in time for 6:00
  // chain() hands over each journey with its planned start of the day
  const runs = [{ b: 1797800000, p: [0, 600], d: [0, 60] }, { b: 1797803600, p: [0, 600], d: [30, 0] }, { b: 1797807200, p: [0, 600], d: [0, 0] }, { b: 1797810800, p: [0, 600], d: [0, 120] }];
  const c = chain({ legs: [{ pat: 0, i: 0, j: 1 }], x: [] }, () => runs);
  assert.equal(c.obs.length, 4); assert.deepEqual(c.obs[0], [(1797800000 + 36000) % 86400, 11]);
});
