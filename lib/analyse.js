// Turns saved vehicle-at-a-stop rows (bus, train, ferry, tram) into the answers on the page. No files or network here, so it can be tested.
//
// Lost time on a road section = how long the bus took there, minus how long that same section takes when it runs well
// (the fastest 15% of buses we saw there). The timetable is rounded to whole minutes, so it is not used for short sections.
export const LATE = 300, EARLY = -60, MIN_SEEN = 8, FAST = 0.15, HELD = 60, SLOTS = ['am', 'day', 'pm', 'eve'];
const SHARES = [0.25, 0.5, 0.75, 1];

export const pct = (sorted, p) => { if (!sorted.length) return null; const i = (sorted.length - 1) * p, a = Math.floor(i); return sorted[a] + (sorted[Math.min(a + 1, sorted.length - 1)] - sorted[a]) * (i - a); };
const asc = (l) => l.slice().sort((a, b) => a - b), med = (l) => pct(asc(l), 0.5), r1 = (x) => Math.round(x * 10) / 10;
// a trip's planned start in unix seconds: date "20261221", start "05:30:00" (Brisbane, UTC+10; may pass 24:00)
export const startOf = (t) => { const [h, m, x] = t.start.split(':').map(Number), d = t.date; return Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) / 1000 - 36000 + h * 3600 + m * 60 + x; };
// fair test for "never sent a position": seen before it was due and still listed 10 minutes after
export const watchedWhole = (t) => t.state !== 3 && t.first <= startOf(t) - 60 && t.last >= startOf(t) + 600;
export const slot = (t) => { const h = ((t + 36000) % 86400) / 3600; return h >= 6 && h < 9 ? 'am' : h >= 9 && h < 15 ? 'day' : h >= 15 && h < 19 ? 'pm' : 'eve'; };
const R = Math.PI / 180;
export const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * R));
// Areas, for buses: Brisbane is everything within 17 km of the city centre; further out a place belongs to the nearest of these centres.
export const CITY = [-27.4698, 153.0251], INNER = 17_000;
export const AREAS = [['brisbane', 'Brisbane', CITY], ['ipswich', 'Ipswich', [-27.6149, 152.7608]], ['logan', 'Logan', [-27.6390, 153.1094]], ['redlands', 'Redlands', [-27.5267, 153.2653]],
  ['moreton-bay', 'Moreton Bay', [-27.2236, 153.0166]], ['gold-coast', 'Gold Coast', [-27.9673, 153.4146]], ['sunshine-coast', 'Sunshine Coast', [-26.6565, 153.0919]]];
export function areaOf(p) {
  if (metres(CITY, p) <= INNER) return 'brisbane';
  let best = null; for (const [id, , at] of AREAS) { const m = metres(at, p); if (!best || m < best.m) best = { m, id }; }
  return best.id;
}
/** The area each route belongs to: where most of its stops were passed. key = what names a route. */
export function routeAreas(trips, stops, key) {
  const area = new Map(), at = (id) => { if (!area.has(id)) area.set(id, stops[id] ? areaOf(stops[id].slice(1)) : null); return area.get(id); }, count = new Map();
  for (const t of trips) { const k = key(t); if (!count.has(k)) count.set(k, {}); const c = count.get(k); for (const s of t.stops) { const a = at(s.stop); if (a) c[a] = (c[a] || 0) + 1; } }
  return new Map([...count].map(([k, c]) => [k, Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || 'brisbane']));
}
const bearing = (a, b) => Math.atan2((b[1] - a[1]) * Math.cos(a[0] * R), b[0] - a[0]) / R;

/** Rows -> one list of passed stops per trip, in order. Only buses that were really sending a position. */
export function tripsOf(rows) {
  const m = new Map();
  for (const r of rows) {
    if (r.live !== 1 || r.skipped || r.arr == null) continue;
    const k = r.date + '|' + r.trip;
    let t = m.get(k); if (!t) m.set(k, t = { date: r.date, id: r.trip, route: r.route, stops: [] });
    t.stops.push({ seq: r.seq, stop: r.stop, planned: r.planned, arr: r.arr, dep: r.dep ?? r.arr, time: r.planned + r.arr, early: r.early });
  }
  for (const t of m.values()) t.stops = t.stops.sort((a, b) => a.seq - b.seq).filter((s, i, l) => !i || s.seq !== l[i - 1].seq);
  return [...m.values()];
}

/** Every pair of neighbouring stops with how long each vehicle needed. Adds `lost` seconds to the later stop of each trip.
 *  split = false (buses): lost = the run from A to B, minus a good run, minus the wait of a bus that was ahead of time.
 *  split = true (trains, ferries, trams: their feed tells arrival and departure apart), lost has 2 parts:
 *    stand = how long it stood at A (left minus came in, against the timetable), minus the short stop that is usual there (the shortest 15%);
 *            never more than how late it left, so a vehicle that came early and waited for its time loses nothing;
 *    move  = how much lateness it gained between leaving A and reaching B, minus the same on a good run.
 *  Why "usual stop": the train timetable gives one time per station, so every train "comes early and leaves late" by its normal stop of about a minute. */
export function linksOf(trips, split = false) {
  const links = new Map();
  for (const t of trips) for (let i = 1; i < t.stops.length; i++) {
    const a = t.stops[i - 1], b = t.stops[i], run = b.time - a.time;
    if (b.seq - a.seq !== 1 || run < 5 || run > 3600) continue;
    const k = a.stop + '>' + b.stop;
    let l = links.get(k); if (!l) links.set(k, l = { key: k, from: a.stop, to: b.stop, seen: [] });
    l.seen.push(split ? { t, i, run, early: Math.max(0, -a.dep), m: b.arr - a.dep, w: a.dep - a.arr, out: Math.max(0, a.dep) } : { t, i, run, early: Math.max(0, -a.arr), m: run });
    b.link = k;
  }
  for (const [k, l] of links) {
    if (l.seen.length < MIN_SEEN) { links.delete(k); for (const s of l.seen) s.t.stops[s.i].link = null; continue; }
    l.fast = pct(asc(l.seen.map((s) => s.m)), FAST); l.lost = 0;
    if (split) l.dwell = Math.max(0, pct(asc(l.seen.map((s) => s.w)), FAST));
    for (const s of l.seen) {
      // a vehicle that is ahead of time may wait on purpose: that part is not the road's fault
      s.move = Math.max(0, s.m - l.fast - s.early); s.stand = split ? Math.min(Math.max(0, s.w - l.dwell), s.out) : 0;
      s.lost = s.move + s.stand; s.t.stops[s.i].lost = s.lost; l.lost += s.lost;
    }
  }
  return links;
}

/** Express and all-stops buses use different stop pairs on the same road: put them together. */
export function sectionsOf(links, stops, keep = 40) {
  const out = [];
  for (const l of [...links.values()].sort((a, b) => b.lost - a.lost)) {
    const a = stops[l.from], b = stops[l.to]; if (!a || !b) continue;
    const A = [a[1], a[2]], B = [b[1], b[2]], mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], len = metres(A, B), dir = bearing(A, B);
    const home = out.find((s) => { const turn = Math.abs(((dir - s.dir + 540) % 360) - 180); return metres(mid, s.mid) < Math.max(150, 0.35 * s.len) && turn < 35 && len < 3 * s.len && s.len < 3 * len; });
    if (home) home.links.push(l); else if (out.length < keep * 3) out.push({ A, B, mid, len, dir, links: [l] });
  }
  for (const s of out) s.lost = s.links.reduce((x, l) => x + l.lost, 0);
  return out.sort((a, b) => b.lost - a.lost).slice(0, keep);
}

/** The road between A and B, cut from a bus shape: the piece of road nearest A to the piece nearest B after it. Falls back to a straight line. */
export function pathOf(A, B, line) {
  if (!line || line.length < 2) return [A, B];
  const near = (P, from) => { let best = { d: Infinity, k: from }; for (let k = from; k < line.length - 1; k++) { const d = gap(P, line[k], line[k + 1]); if (d < best.d) best = { d, k }; } return best; };
  const a = near(A, 0), b = near(B, a.k), out = [A, ...line.slice(a.k + 1, b.k + 1), B];
  const long = out.slice(1).reduce((s, p, k) => s + metres(out[k], p), 0);
  return a.d > 80 || b.d > 80 || long > 3 * metres(A, B) + 200 ? [A, B] : out;
}
// metres from P to the piece of road Q-R (flat earth is fine at this size)
function gap(P, Q, R) {
  const c = Math.cos(P[0] * Math.PI / 180), x = (p) => [p[1] * c * 111320, p[0] * 110540], [px, py] = x(P), [qx, qy] = x(Q), [rx, ry] = x(R), dx = rx - qx, dy = ry - qy, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - qx) * dx + (py - qy) * dy) / L)) : 0;
  return Math.hypot(px - qx - t * dx, py - qy - t * dy);
}

/** What if this section ran as well as it does at its best? Later stops of the same buses get the minutes back. */
export function whatIf(section, share) {
  const save = new Map(); let late = 0, fixed = 0, minutes = 0;
  for (const l of section.links) for (const s of l.seen) { const m = save.get(s.t) || { from: Infinity, sec: 0 }; m.sec += s.lost * share; m.from = Math.min(m.from, s.i); save.set(s.t, m); }
  for (const [t, m] of save) {
    minutes += m.sec / 60;
    for (let i = m.from; i < t.stops.length; i++) { const d = t.stops[i].arr; if (d > LATE) { late++; if (d - m.sec <= LATE) fixed++; } }
  }
  return { share, minutes: Math.round(minutes), late, fixed };
}

/** Does the delay look like the road or like the timetable? Words on the page say "leans", never "is". */
export function lean(section) {
  const by = new Map();
  for (const l of section.links) for (const s of l.seen) { if (!by.has(s.t.route)) by.set(s.t.route, []); by.get(s.t.route).push(s.lost); }
  const tested = [...by.values()].filter((x) => x.length >= 3), slow = tested.filter((x) => x.reduce((a, b) => a + b, 0) / x.length >= 30).length;
  return { routes: by.size, tested: tested.length, slow, kind: tested.length < 2 ? 'one' : slow === 0 ? 'few' : slow / tested.length >= 0.6 ? 'road' : 'route' };
}

/** One stop pattern of one route, stop by stop: where the delay starts, grows and is won back.
 *  Buses that follow different roads (another shape) are kept apart, so stops never mix between patterns.
 *  `runs` holds each bus on its own: b = planned time at its first stop seen, p = planned seconds after b, d = seconds late (minus = early). */
export function livesOf(trips, info, stops, min = 5, keepRuns = 300) {
  const groups = new Map();
  for (const t of trips) { const i = info[t.id]; if (!i || t.stops.length < 4) continue; const k = t.route + '|' + i[0] + '|' + (i[2] || ''); if (!groups.has(k)) groups.set(k, { route: t.route, dir: i[0], shape: i[2] || '', heads: {}, trips: [] }); const g = groups.get(k); g.trips.push(t); g.heads[i[1]] = (g.heads[i[1]] || 0) + 1; }
  const out = [];
  for (const g of groups.values()) {
    if (g.trips.length < min) continue;
    const seen = new Map();
    for (const t of g.trips) for (const s of t.stops) { if (!seen.has(s.stop)) seen.set(s.stop, { seq: [], d: [] }); const x = seen.get(s.stop); x.seq.push(s.seq); x.d.push(s.seq === 1 ? Math.max(0, s.arr) : s.arr); }   // at the first stop an early bus just waits
    const line = [...seen].filter(([, x]) => x.d.length >= Math.max(4, g.trips.length * 0.35)).map(([id, x]) => { const d = asc(x.d); return { id, seq: med(x.seq), n: d.length, mid: pct(d, 0.5), lo: pct(d, 0.2), hi: pct(d, 0.8) }; }).sort((a, b) => a.seq - b.seq);
    if (line.length < 5) continue;
    const end = line.at(-1), spread = end.hi - end.lo; let grow = null, gain = null;
    for (let i = 1; i < line.length; i++) { const c = line[i].mid - line[i - 1].mid; if (!grow || c > grow.sec) grow = { i, sec: c }; if (!gain || c < gain.sec) gain = { i, sec: c }; }
    const kind = g.trips.length < 10 ? 'few' : end.mid >= 180 && spread <= 240 ? 'steady' : end.hi >= LATE ? 'swings' : 'fine';
    const at = new Map(line.map((s, i) => [s.id, i])), runs = [];
    for (const t of g.trips) {
      const p = Array(line.length).fill(null), d = Array(line.length).fill(null); let b = null, n = 0;
      for (const s of t.stops) { const i = at.get(s.stop); if (i == null || d[i] != null) continue; b ??= s.planned; p[i] = s.planned - b; d[i] = s.seq === 1 ? Math.max(0, s.arr) : s.arr; n++; }
      if (n >= 2) runs.push({ b, p, d });
    }
    runs.sort((x, y) => y.b - x.b);
    out.push({ shape: g.shape, ids: line.map((s) => s.id), runs: runs.slice(0, keepRuns), route: g.route, dir: g.dir, head: Object.entries(g.heads).sort((a, b) => b[1] - a[1])[0][0], trips: g.trips.length, kind, spread: r1(spread / 60),
      grow: grow.sec >= 30 ? [grow.i, r1(grow.sec / 60)] : null, gain: gain.sec <= -30 ? [gain.i, r1(gain.sec / 60)] : null,
      stops: line.map((s) => [stops[s.id]?.[0] || s.id, r1(s.mid / 60), r1(s.lo / 60), r1(s.hi / 60), s.n]) });
  }
  return out.sort((a, b) => b.trips - a.trips);
}

/** The whole network at once: how its trips ended (late and early, in % of trips) and, for each hour of the day in Brisbane, the share of trips that ended late.
 *  Same rule as routeScores: a trip is judged at the last stop where it was seen. hours[h] = [late %, trips]. */
export function network(trips, min = 4) {
  const hours = Array.from({ length: 24 }, () => [0, 0]), p = (x, of) => (of ? Math.round(100 * x / of) : 0); let n = 0, late = 0, early = 0;
  for (const t of trips) {
    if (t.stops.length < min) continue;
    const e = t.stops.at(-1), h = Math.floor(((e.planned + 36000) % 86400) / 3600); n++; hours[h][1]++;
    if (e.arr > LATE) { late++; hours[h][0]++; } else if (e.arr < EARLY) early++;
  }
  return { trips: n, late: p(late, n), early: p(early, n), hours: hours.map(([x, k]) => [p(x, k), k]) };
}

/** Two buses of one route planned 5 minutes or more apart that reached a stop less than 2 minutes apart. Counted once per pair. */
export function bunches(trips, info) {
  const at = new Map();
  for (const t of trips) for (const s of t.stops) { const k = [t.date, t.route, info[t.id]?.[0] ?? '', s.stop].join('|'); if (!at.has(k)) at.set(k, []); at.get(k).push({ t, s }); }
  const pairs = new Map(), routes = new Map();
  for (const l of at.values()) {
    l.sort((a, b) => a.s.time - b.s.time);
    for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; if (b.s.time - a.s.time < 120 && Math.abs(b.s.planned - a.s.planned) >= 300) { const k = [a.t.date, a.t.id, b.t.id].sort().join('|'); if (!pairs.has(k)) { pairs.set(k, 1); routes.set(a.t.route, (routes.get(a.t.route) || 0) + 1); } } }
  }
  return { pairs: pairs.size, routes: [...routes].sort((a, b) => b[1] - a[1]) };
}

/** How good was the arrival time Translink promised about 10 minutes before? */
export function promise(trips) {
  const e = []; for (const t of trips) for (const s of t.stops) if (s.early != null) e.push(s.arr - s.early);
  if (!e.length) return { n: 0 };
  return { n: e.length, within2: r1(100 * e.filter((x) => Math.abs(x) <= 120).length / e.length), later: r1(100 * e.filter((x) => x > 120).length / e.length), sooner: r1(100 * e.filter((x) => x < -120).length / e.length), typical: r1(med(e.map(Math.abs)) / 60) };
}

/** "Logan Rd at Wanda, stop 40" + "Logan Rd at Dittmer Park, stop 41" -> "Logan Rd: Wanda to Dittmer Park" */
export function title(a, b) {
  const cut = (s) => s.replace(/,? (stop|platform) [\w/]+$/i, '').replace(/, \d+\w?$/, ''), p = (s) => cut(s).match(/^(.+?) (?:at|near|opp|before|after) (.+)$/), x = p(a), y = p(b);
  return x && y && x[1] === y[1] && x[2] !== y[2] ? `${x[1]}: ${x[2]} to ${y[2]}` : `${cut(a)} to ${cut(b)}`;
}

export function sectionReport(s, stops, routes) {
  const name = (id) => stops[id][0], main = s.links[0], slots = Object.fromEntries(SLOTS.map((x) => [x, []])), rt = new Map(); let buses = 0;   // rt: every route that passes here -> what each of its buses lost
  for (const l of s.links) for (const x of l.seen) { buses++; slots[slot(x.t.stops[x.i].planned)].push(x.lost); if (!rt.has(x.t.route)) rt.set(x.t.route, []); rt.get(x.t.route).push(x.lost); }
  const all = asc(s.links.flatMap((l) => l.seen.map((x) => x.lost)));
  // where the lost time goes, for vehicles whose standing and moving can be told apart: share lost standing at A, and what a typical one loses in each part
  const seen = s.links.flatMap((l) => l.seen), st = seen.reduce((a, x) => a + x.stand, 0), mv = seen.reduce((a, x) => a + x.move, 0);
  const parts = main.dwell == null ? null : { at: name(main.from).replace(/,? platform [\w/]+$/i, ''), stand: st + mv ? Math.round(100 * st / (st + mv)) : 0, standTypical: Math.round(med(seen.map((x) => x.stand))), moveTypical: Math.round(med(seen.map((x) => x.move))) };
  return { ...(parts ? { parts } : {}), name: title(name(main.from), name(main.to)), a: s.A, b: s.B, km: r1(s.len / 1000), buses, lost: Math.round(s.lost / 60), typical: Math.round(pct(all, 0.5)), held: all.filter((x) => x >= HELD).length, bad: Math.round(pct(all, 0.9)), slots: SLOTS.map((x) => [slots[x].length ? Math.round(med(slots[x])) : 0, slots[x].length]), lean: lean(s),
    routes: [...rt].sort((a, b) => b[1].length - a[1].length).map(([r, l]) => [routes[r]?.[0] || r, l.length, Math.round(med(l))]), fix: SHARES.map((x) => whatIf(s, x)) };
}

/** One line per route: how often its buses end late. Shares and middle values only, so nothing grows as more data comes in.
 *  A trip counts as late when it was more than 5 minutes behind at the last stop where it was seen, and as early when it was more than 1 minute ahead there.
 *  slots: for each time of day, the share of late trips and how many trips. */
export function routeScores(trips, key = (t) => t.route, min = 4) {
  const by = new Map();
  for (const t of trips) {
    if (t.stops.length < min) continue;
    const k = key(t); if (!by.has(k)) by.set(k, { end: [], stops: 0, late: 0, slots: Object.fromEntries(SLOTS.map((x) => [x, []])) });
    const g = by.get(k), e = t.stops.at(-1); g.end.push(e.arr); g.slots[slot(e.planned)].push(e.arr); g.stops += t.stops.length; g.late += t.stops.filter((s) => s.arr > LATE).length;
  }
  return [...by].map(([route, g]) => ({ route, trips: g.end.length, lateTrips: Math.round(100 * g.end.filter((x) => x > LATE).length / g.end.length), earlyTrips: Math.round(100 * g.end.filter((x) => x < EARLY).length / g.end.length),
    slots: SLOTS.map((x) => [g.slots[x].length ? Math.round(100 * g.slots[x].filter((y) => y > LATE).length / g.slots[x].length) : 0, g.slots[x].length]), end: r1(med(g.end) / 60), bad: r1(pct(asc(g.end), 0.9) / 60), stopsLate: Math.round(100 * g.late / g.stops) }))
    .sort((a, b) => b.lateTrips - a.lateTrips || b.end - a.end);
}
