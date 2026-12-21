import test from 'node:test'; import assert from 'node:assert/strict'; import * as A from '../lib/analyse.js';
const stops = { A: ['A st', -27.5, 153.0], B: ['B st', -27.495, 153.0], C: ['C st', -27.49, 153.0], D: ['D st', -27.48, 153.0] };
const T0 = 1797800000; // 06:53 Brisbane
// runs = seconds for A>B; B>C always takes 100. Planned 100 each.
const rows = (runs, route = '1', start = 0) => runs.flatMap((r, i) => { const p = T0 + i * 600, b = { date: 'd', trip: route + i, route, live: 1, skipped: 0, early: null }; return [{ ...b, seq: 1, stop: 'A', planned: p, arr: start }, { ...b, seq: 2, stop: 'B', planned: p + 100, arr: start + r - 100 }, { ...b, seq: 3, stop: 'C', planned: p + 200, arr: start + r - 100 }]; });
const build = (r) => { const trips = A.tripsOf(r), links = A.linksOf(trips); return { trips, links }; };

test('lost time is measured against the good runs of the same section', () => {
  const { links } = build(rows([100, 100, 100, 100, 100, 100, 100, 400]));
  assert.equal(links.get('A>B').fast, 100); assert.equal(links.get('A>B').lost, 300); assert.equal(links.get('B>C').lost, 0);
});
test('a section seen fewer than 8 times is left out', () => assert.equal(build(rows([100, 400])).links.size, 0));
test('a bus that is early and waits is not counted as road delay', () => assert.equal(build(rows([100, 100, 100, 100, 100, 100, 100, 160], '1', -60)).links.get('A>B').lost, 0));
test('buses without a position are ignored', () => assert.equal(A.tripsOf(rows([100]).map((r) => ({ ...r, live: 0 }))).length, 0));
test('fixing a section gives minutes back and makes later stops on time', () => {
  const { links } = build(rows([100, 100, 100, 100, 100, 100, 100, 500])), s = A.sectionsOf(links, stops)[0];
  assert.deepEqual(A.whatIf(s, 1), { share: 1, minutes: 7, late: 2, fixed: 2 });
  assert.equal(A.whatIf(s, 0.25).fixed, 2); // 400 late - 100 = 300, which is no longer "more than 5 minutes"
});
test('several slow routes lean to the road, one slow route among many leans to the route', () => {
  const slow = [100, 100, 400, 400, 400, 400], ok = [100, 100, 100, 100, 100, 100];
  const kind = (...l) => A.lean(A.sectionsOf(build(l.flatMap((r, i) => rows(r, String(i)))).links, stops)[0]).kind;
  assert.equal(kind(slow, slow, slow), 'road'); assert.equal(kind(slow, ok, ok), 'route'); assert.equal(kind([...slow, ...slow]), 'one');
});
test('opposite directions of a road stay apart', () => {
  const back = rows(Array(8).fill(300), '2').filter((r) => r.seq < 3).map((r) => ({ ...r, stop: r.stop === 'A' ? 'B' : 'A' }));
  const s = A.sectionsOf(build([...rows(Array(8).fill(100)), ...back]).links, stops); assert.ok(s.every((x) => x.links.length === 1));
});
test('trip life finds where the delay starts, and calls an equal delay steady', () => {
  const r = Array.from({ length: 12 }, (_, i) => ['A', 'B', 'C', 'D', 'E', 'F'].map((s, k) => ({ date: 'd', trip: 't' + i, route: '1', live: 1, skipped: 0, early: null, seq: k + 1, stop: s, planned: T0 + i * 900 + k * 60, arr: k < 3 ? 0 : 240 }))).flat();
  const l = A.livesOf(A.tripsOf(r), Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['t' + i, [0, 'City']])), stops)[0];
  assert.equal(l.kind, 'steady'); assert.deepEqual(l.grow, [3, 4]); assert.equal(l.gain, null);
});
test('two buses that were planned 10 minutes apart and arrive together are one bunch, not one per stop', () => {
  const r = rows([100, 100]).map((x) => (x.trip === '10' ? { ...x, arr: x.arr + 560 } : x)); assert.equal(A.bunches(A.tripsOf(r), {}).pairs, 1);
});
test('time of day uses Brisbane time', () => { assert.equal(A.slot(T0), 'am'); assert.equal(A.slot(T0 + 9 * 3600), 'pm'); });
test('section names are short and keep both ends', () => {
  assert.equal(A.title('Logan Rd at Wanda, stop 40', 'Logan Rd at Dittmer Park, stop 70/71'), 'Logan Rd: Wanda to Dittmer Park');
  assert.equal(A.title('Mater Hill station, platform 1', 'Cultural Centre station, platform 1'), 'Mater Hill station to Cultural Centre station');
  assert.equal(A.title('Pinelands', 'Mains Rd at Altandi, stop 68'), 'Pinelands to Mains Rd at Altandi');
});
test('a bus that turns up early at its first stop counts as on time there', () => {
  const r = Array.from({ length: 12 }, (_, i) => ['A', 'B', 'C', 'D', 'E', 'F'].map((s, k) => ({ date: 'd', trip: 't' + i, route: '1', live: 1, skipped: 0, early: null, seq: k + 1, stop: s, planned: T0 + i * 900 + k * 60, arr: k === 0 ? -900 : 0 }))).flat();
  const l = A.livesOf(A.tripsOf(r), Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['t' + i, [0, 'City']])), stops)[0];
  assert.deepEqual(l.stops[0].slice(1, 4), [0, 0, 0]); assert.equal(l.gain, null);
});
test('a trip counts as watched only if it was listed before it was due and 10 minutes after', () => {
  const t = { date: '20261221', start: '06:00:00', state: 0 }, s = A.startOf(t);
  assert.equal(s, Date.UTC(2026, 11, 20, 20, 0, 0) / 1000);
  assert.equal(A.watchedWhole({ ...t, first: s - 120, last: s + 900 }), true);
  assert.equal(A.watchedWhole({ ...t, first: s - 120, last: s - 60 }), false);
  assert.equal(A.watchedWhole({ ...t, first: s + 60, last: s + 900 }), false);
  assert.equal(A.watchedWhole({ ...t, state: 3, first: s - 120, last: s + 900 }), false);
});
test('a section follows the road shape between its 2 stops, and falls back to a straight line', () => {
  const road = [[-27.47, 153.00], [-27.47, 153.005], [-27.465, 153.005], [-27.465, 153.01], [-27.46, 153.01]];
  const p = A.pathOf([-27.47, 153.0049], [-27.465, 153.0099], road);
  assert.deepEqual(p, [[-27.47, 153.0049], [-27.47, 153.005], [-27.465, 153.005], [-27.465, 153.0099]]);
  assert.deepEqual(A.pathOf([-27.47, 153.0049], [-27.40, 153.2], road), [[-27.47, 153.0049], [-27.40, 153.2]]);
  assert.deepEqual(A.pathOf([1, 2], [3, 4], undefined), [[1, 2], [3, 4]]);
});
test('when no route is slow on a usual run, the lean says so instead of blaming routes', () => {
  const seen = (route, lost) => Array.from({ length: 4 }, () => ({ t: { route }, lost }));
  assert.equal(A.lean({ links: [{ seen: [...seen('a', 5), ...seen('b', 10), ...seen('c', 0)] }] }).kind, 'few');
  assert.equal(A.lean({ links: [{ seen: [...seen('a', 60), ...seen('b', 10), ...seen('c', 0)] }] }).kind, 'route');
});
test('each bus is kept on its own, stop by stop, and buses that take another road are a separate pattern', () => {
  const run = (i, late) => ['A', 'B', 'C', 'D', 'E', 'F'].map((s, k) => ({ date: 'd', trip: 't' + i, route: '1', live: 1, skipped: 0, early: null, seq: k + 1, stop: s, planned: T0 + i * 900 + k * 60, arr: k === 0 ? -120 : late }));
  const r = Array.from({ length: 12 }, (_, i) => run(i, i < 6 ? 60 : 120)).flat();
  const info = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['t' + i, [0, 'City', i < 6 ? 'road1' : 'road2']]));
  const l = A.livesOf(A.tripsOf(r), info, stops);
  assert.equal(l.length, 2); assert.deepEqual(l.map((x) => x.shape).sort(), ['road1', 'road2']);
  const p = l.find((x) => x.shape === 'road2'), bus = p.runs[0];
  assert.deepEqual(p.ids, ['A', 'B', 'C', 'D', 'E', 'F']); assert.equal(p.runs.length, 6);
  assert.equal(bus.b, T0 + 11 * 900);                         // newest bus first
  assert.deepEqual(bus.p, [0, 60, 120, 180, 240, 300]);       // planned seconds after its first stop
  assert.deepEqual(bus.d, [0, 120, 120, 120, 120, 120]);      // seconds late; early at the first stop counts as on time
});
test('a bus that was not seen at a stop has an empty place there, not a guess', () => {
  const r = Array.from({ length: 6 }, (_, i) => ['A', 'B', 'C', 'D', 'E', 'F'].map((s, k) => ({ date: 'd', trip: 't' + i, route: '1', live: 1, skipped: 0, early: null, seq: k + 1, stop: s, planned: T0 + i * 900 + k * 60, arr: 30 }))).flat().filter((x) => !(x.trip === 't5' && x.stop === 'C'));
  const p = A.livesOf(A.tripsOf(r), Object.fromEntries(Array.from({ length: 6 }, (_, i) => ['t' + i, [0, 'City', 's']])), stops)[0];
  assert.deepEqual(p.runs[0].d, [30, 30, null, 30, 30, 30]); assert.deepEqual(p.runs[0].p, [0, 60, null, 180, 240, 300]);
});

// ---- A to B from any 2 points (public/plan.js)
import * as P from '../public/plan.js';
const S2 = { a1: ['Near A', -27.5000, 153.000], a2: ['Far from A', -27.5040, 153.000], m: ['Middle', -27.4900, 153.000], b1: ['Near B', -27.4800, 153.000], far: ['Other suburb', -27.4000, 153.2] };
test('A to B finds the buses that pass a stop near A and later a stop near B, and picks the pair with the least walking', () => {
  const index = [{ n: 0, ids: ['a2', 'a1', 'm', 'b1'] }, { n: 1, ids: ['b1', 'm', 'a1'] }, { n: 2, ids: ['far', 'm'] }];
  const c = P.candidates([-27.5001, 153.000], [-27.4801, 153.000], index, S2);
  assert.equal(c.ring, 600); assert.equal(c.list.length, 1);                 // pattern 1 runs the wrong way, pattern 2 does not come near
  assert.deepEqual([c.list[0].pat, c.list[0].i, c.list[0].j], [0, 1, 3]);       // gets on at a1 (11 m away), not at a2 (430 m away)
  assert.ok(c.list[0].wa < 20 && c.list[0].wb < 20);
});
test('A to B looks further away only when no bus joins the 2 places nearby', () => {
  const index = [{ n: 0, ids: ['a2', 'm', 'b1'] }];
  assert.equal(P.candidates([-27.4975, 153.000], [-27.4801, 153.000], index, S2).ring, 1000);   // a2 is 720 m away
  assert.deepEqual(P.candidates([-27.6, 153.000], [-27.4801, 153.000], index, S2), { ring: null, list: [] });
});
test('a ride is scored from the planned start, so a late bus costs its wait too; door to door adds the walking', () => {
  const run = (late) => ({ b: T0, p: [0, 600], d: [late, late] }), runs = [...Array(9).fill(run(0)), run(600)], one = (pat, wa) => ({ legs: [{ pat, i: 0, j: 1 }], wa, wb: 0, x: [] });
  const c = P.chain(one(0, 0), () => runs);
  assert.deepEqual([c.n, c.rides[0].plan, c.usual, c.safe, c.late], [10, 10, 10, 11, 10]);
  assert.equal(P.chain(one(0, 0), () => runs, 'pm'), null); assert.equal(P.chain(one(0, 0), () => runs, 'am').n, 10);
  const r = P.plans([one(7, 240)], (n) => (n === 7 ? runs : []), 'pm');
  assert.equal(r.wide, true); assert.equal(r.rows[0].legs[0].pat, 7); assert.equal(r.rows[0].n, 10); assert.equal(r.rows[0].walkA, 4); assert.equal(r.rows[0].door, 4 + 11 + 0);
  assert.equal(P.plans([one(0, 0)], () => runs.slice(0, 3), 'all').rows.length, 0);   // fewer than 4 buses seen: not offered
});
test('A to B with one change: 2 routes that meet within a short walk, never 2 buses of the same route', () => {
  const S3 = { ...S2, x1: ['Across the road from Middle', -27.4900, 153.001] };   // about 100 m from m
  const index = [{ n: 0, short: '10', ids: ['a1', 'm', 'far'], t: [0, 300, 2000] }, { n: 1, short: '20', ids: ['x1', 'b1'], t: [0, 600] }, { n: 2, short: '10', ids: ['x1', 'b1'], t: [0, 500] }];
  const c = P.changes([-27.5001, 153.000], [-27.4801, 153.000], index, S3);
  assert.equal(c.length, 1); assert.deepEqual(c[0].legs.map(({ any, ...l }) => l), [{ pat: 0, i: 0, j: 1 }, { pat: 1, i: 0, j: 1 }]);
  assert.deepEqual(c[0].legs[1].any.map((l) => l.pat), [1, 2]);   // at the change stop either bus to b1 will do, also the one of route 10
  assert.ok(c[0].x[0] > 80 && c[0].x[0] < 120);
});
test('a change is scored from real connections: the bus that really came next after the walk', () => {
  const first = Array.from({ length: 10 }, (_, k) => ({ b: T0 + k * 600, p: [0, 300], d: [0, 0] }));                                  // reaches the change stop 5 min after each start
  const second = Array.from({ length: 12 }, (_, k) => ({ b: T0 + 540 + k * 600, p: [0, 600], d: k === 3 ? [600, 600] : [0, 0] }));    // leaves 4 min later; one bus runs 10 min late
  const opt = { legs: [{ pat: 0, i: 0, j: 1 }, { pat: 1, i: 0, j: 1 }], wa: 0, wb: 0, x: [100] }, c = P.chain(opt, (n) => [first, second][n]);
  assert.equal(c.n, 10); assert.deepEqual(c.rides, [{ plan: 5, usual: 5 }, { plan: 10, usual: 10 }]);
  assert.deepEqual(c.waits, [{ usual: 2, bad: 3 }]);      // 2 min walk, then 2 min wait; the late bus makes 1 wait 12 min
  assert.equal(c.usual, 5 + 2 + 2 + 10); assert.equal(c.safe, 20); assert.equal(c.late, null);
  assert.equal(P.chain(opt, (n) => [first, []][n]), null);  // no second bus seen: nothing to say
  assert.equal(P.every(first.map((r) => r.b)), 10);
  const more = second.map((r) => ({ ...r, b: r.b - 60, d: [0, 0] })), both = { ...opt, legs: [opt.legs[0], { ...opt.legs[1], any: [{ pat: 1, i: 0, j: 1 }, { pat: 2, i: 0, j: 1 }] }] };
  assert.deepEqual(P.chain(both, (n) => [first, second, more][n]).waits, [{ usual: 1, bad: 1 }]);   // another route between the same 2 stops comes 1 min sooner: take that one
});
test('a late bus is forecast from buses that were about as late at the same stop', () => {
  const runs = [...Array(10).fill({ d: [0, 60, 120] }), ...Array(10).fill({ d: [300, 300, 900] })];
  const f = P.forecast(runs, 0, 300);
  assert.deepEqual(f.map((x) => [x.m, x.n, x.like, x.mid, x.late]), [[1, 10, true, 5, 0], [2, 10, true, 15, 100]]);
  const g = P.forecast(runs, 0, 150);                          // no bus was about 2.5 min late there: all 20 buses are used
  assert.deepEqual([g[1].n, g[1].like, g[1].late], [20, false, 50]);
});
test('a road section lists every route that passes, with how many buses and what the middle bus of that route loses', () => {
  const r = [...rows([100, 100, 100, 100, 100, 100], 'a'), ...rows([100, 100, 160, 160, 160, 160], 'b')];
  const s = A.sectionsOf(build(r).links, stops).find((x) => x.links[0].key === 'A>B'), rep = A.sectionReport(s, stops, { a: ['10'], b: ['20'] });
  assert.deepEqual(rep.routes, [['10', 6, 0], ['20', 6, 60]]); assert.equal(rep.typical, 0); assert.equal(rep.buses, 12);
  assert.equal(rep.held, 4);   // held up = lost 1 minute or more here: the 4 slow buses of route 20, counted, never minutes added up
  assert.equal(rep.slots.reduce((n, y) => n + y[1], 0), 12); assert.ok(rep.slots.every((y) => y[1] === 0 || y[0] === 0));   // per time of day: the middle bus and how many buses, not a sum
});
test('routes are ranked by the share of their trips that end late, not by a total', () => {
  const trip = (route, i, end) => ['A', 'B', 'C', 'D'].map((s, k) => ({ date: 'd', trip: route + i, route, live: 1, skipped: 0, early: null, seq: k + 1, stop: s, planned: T0 + i * 600 + k * 60, arr: k === 3 ? end : 0 }));
  const r = [...Array.from({ length: 10 }, (_, i) => trip('a', i, i < 4 ? 400 : 0)), ...Array.from({ length: 100 }, (_, i) => trip('b', i, i < 10 ? 900 : 60))].flat();
  const s = A.routeScores(A.tripsOf(r));
  assert.deepEqual(s.map((x) => x.route), ['a', 'b']);                      // a: 4 of 10 late; b has more late trips in total but only 1 in 10
  assert.deepEqual([s[0].trips, s[0].lateTrips, s[0].end, s[0].stopsLate], [10, 40, 0, 10]);
  assert.deepEqual([s[1].trips, s[1].lateTrips, s[1].end], [100, 10, 1]);
  assert.deepEqual([s[0].earlyTrips, s[0].slots.reduce((n, y) => n + y[1], 0)], [0, 10]);   // each trip sits in one time of day
  const c = A.routeScores(A.tripsOf(Array.from({ length: 10 }, (_, i) => trip('c', i, i < 4 ? 900 : -600)).flat()))[0];
  assert.deepEqual([c.lateTrips, c.earlyTrips, c.end], [40, 60, -10]);       // 4 of 10 late and still an early middle trip: the trips split in 2 groups
});
test('the network view gives shares of trips, and the late share for each hour of the day', () => {
  const trip = (i, at, end) => ['A', 'B', 'C', 'D'].map((s, k) => ({ date: 'd', trip: 't' + i, route: 'a', live: 1, skipped: 0, early: null, seq: k + 1, stop: s, planned: at + k * 60, arr: k === 3 ? end : 0 }));
  const six = T0, nine = T0 + 3 * 3600;                       // 06:53 and 09:53 in Brisbane
  const n = A.network(A.tripsOf([trip(0, six, 400), trip(1, six, 0), trip(2, six, 0), trip(3, six, -120), trip(4, nine, 900), trip(5, nine, 900)].flat()));
  assert.deepEqual([n.trips, n.late, n.early], [6, 50, 17]);
  assert.deepEqual([n.hours[6], n.hours[9], n.hours[12]], [[25, 4], [100, 2], [0, 0]]);
  assert.equal(n.hours.length, 24);
});
