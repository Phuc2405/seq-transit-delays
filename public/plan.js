// From any point to any point by bus, direct or with one change, and what a late bus does next. No page and no network in here, so it can be tested.
//
// 1. Find the stops you can walk to from A and from B. Start with 600 m; if no bus joins the two, try 1 km, then 1.5 km.
// 2. Keep every stop pattern that passes a stop near A and, later, a stop near B. Of all such pairs take the one with the least walking.
// 3. Score it with what its buses really did between those 2 stops, and add the walking at both ends.
// 4. With a change: follow each bus of the first route to the change stop and see which bus of the second route really came next.
export const RINGS = [600, 1000, 1500];   // metres in a straight line
export const WALK = 80, DETOUR = 1.3;     // 80 m a minute (4.8 km/h); streets are about 1.3 times longer than the straight line
export const LATE = 300, MIN_SEEN = 4;
export const CHANGE = 250, MARGIN = 60, MAXWAIT = 3600;   // walk at most 250 m between 2 buses; at least 1 minute to change; a wait of over an hour means the watching stopped
const R = Math.PI / 180;
export const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * R));
export const walkMin = (m) => Math.ceil((m * DETOUR) / WALK);
export const slot = (t) => { const h = ((t + 36000) % 86400) / 3600; return h >= 6 && h < 9 ? 'am' : h >= 9 && h < 15 ? 'day' : h >= 15 && h < 19 ? 'pm' : 'eve'; };   // Brisbane time
const pct = (l, p) => { const i = (l.length - 1) * p, a = Math.floor(i); return l[a] + (l[Math.min(a + 1, l.length - 1)] - l[a]) * (i - a); };
const asc = (l) => l.slice().sort((a, b) => a - b);

/** Stops within `ring` metres of a point: Map(stop id -> metres). stops = { id: [name, lat, lon] } */
export function within(at, stops, ring) {
  const near = new Map();
  for (const id in stops) { const m = metres(at, [stops[id][1], stops[id][2]]); if (m <= ring) near.set(id, m); }
  return near;
}

/** Patterns that join A to B: [{ pat, i, j, wa, wb }] = pattern number, the stop to get on, the stop to get off, metres to walk at each end. */
export function candidates(A, B, index, stops, rings = RINGS) {
  for (const ring of rings) {
    const na = within(A, stops, ring), nb = within(B, stops, ring), list = [];
    for (const p of index) {
      let best = null;
      p.ids.forEach((a, i) => {
        const wa = na.get(a); if (wa == null) return;
        for (let j = i + 1; j < p.ids.length; j++) { const wb = nb.get(p.ids[j]); if (wb != null && (!best || wa + wb < best.wa + best.wb)) best = { pat: p.n, i, j, wa, wb }; }
      });
      if (best) list.push(best);
    }
    if (list.length) return { ring, list };
  }
  return { ring: null, list: [] };
}

/** A to B with one change of bus: [{ legs: [{ pat, i, j }, { pat, i, j }], wa, wb, x: [metres to walk between the 2 buses], est }].
 *  Each pattern is used from its stop nearest to A, or to its stop nearest to B. For every pair of patterns of different routes, the change is made where the
 *  timetable (index[n].t = planned seconds from the first stop) plus the walk between the 2 stops is shortest. One choice is kept per set of 4 stops; each leg lists in `any` every pattern that runs between its 2 stops. */
export function changes(A, B, index, stops, ring = RINGS[0], keep = 12) {
  const na = within(A, stops, ring), nb = within(B, stops, ring), on = [], off = new Map(), cells = new Map(), best = new Map();
  const cell = (id, dx = 0, dy = 0) => (Math.floor(stops[id][1] * 300) + dx) + '|' + (Math.floor(stops[id][2] * 300) + dy);   // boxes of about 350 m
  for (const p of index) {
    let a = null, b = null;
    p.ids.forEach((id, k) => {
      const wa = na.get(id), wb = nb.get(id);
      if (wa != null && k < p.ids.length - 1 && (!a || wa <= a.m)) a = { k, m: wa };
      if (wb != null && k > 0 && (!b || wb < b.m)) b = { k, m: wb };
    });
    if (a && stops[p.ids[a.k]]) on.push({ p, ...a });
    if (b) for (let u = 0; u < b.k; u++) { const id = p.ids[u]; if (!stops[id]) continue; if (!off.has(id)) { off.set(id, []); const c = cell(id); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(id); } off.get(id).push({ p, u, j: b.k, m: b.m }); }
  }
  const close = new Map(), near = (id) => {   // stops where a bus towards B can be boarded, within CHANGE metres of this stop
    if (!close.has(id)) { const l = []; for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const y of cells.get(cell(id, dx, dy)) || []) { const m = y === id ? 0 : metres(stops[id].slice(1), stops[y].slice(1)); if (m <= CHANGE) l.push([y, m]); } close.set(id, l); }
    return close.get(id);
  };
  for (const a of on) for (let s = a.k + 1; s < a.p.ids.length; s++) {
    if (!stops[a.p.ids[s]]) continue;
    for (const [y, m] of near(a.p.ids[s])) for (const q of off.get(y)) {
      if (q.p.short === a.p.short) continue;
      const est = (walkMin(a.m) + walkMin(m) + walkMin(q.m)) * 60 + a.p.t[s] - a.p.t[a.k] + q.p.t[q.j] - q.p.t[q.u], key = a.p.short + '>' + q.p.short, old = best.get(key);
      if (!old || est < old.est) best.set(key, { legs: [{ pat: a.p.n, i: a.k, j: s }, { pat: q.p.n, i: q.u, j: q.j }], wa: a.m, wb: q.m, x: [m], est });
    }
  }
  // the same 4 stops can be reached by several pairs of routes: that is one choice, and any of those buses will do
  const seen = new Set(), out = [], byN = new Map(index.map((p) => [p.n, p]));   // index may be a part of the full list (one kind of vehicle), so look patterns up by their number
  for (const o of [...best.values()].sort((x, y) => x.est - y.est)) {
    const key = o.legs.map((l) => byN.get(l.pat).ids[l.i] + '>' + byN.get(l.pat).ids[l.j]).join('|'); if (seen.has(key)) continue;
    seen.add(key); out.push({ ...o, legs: o.legs.map((l) => ({ ...l, any: alike(index, l) })) }); if (out.length === keep) break;
  }
  return out;
}

/** Every pattern that runs from the same stop to the same stop as this leg. At a busy stop you take whichever of them comes first. */
export function alike(index, leg) {
  const p = index.find((q) => q.n === leg.pat), a = p.ids[leg.i], b = p.ids[leg.j], out = [];
  for (const q of index) { const i = q.ids.indexOf(a), j = i < 0 ? -1 : q.ids.indexOf(b, i + 1); if (j > 0) out.push({ pat: q.n, i, j }); }
  return out;
}

/** What really happened on these buses, one after the other. Each bus of the first leg is followed: when it really reached the change stop, which bus of the
 *  next leg really came next (after the walk, at least 1 minute), and when that one really arrived. Minutes count from the planned start at the first stop,
 *  so a first bus that comes late costs its wait too. A leg with `any` (a list of legs between the same 2 stops) takes whichever of those buses comes first.
 *  Works for 1 leg (no change) and for any number of changes. */
export function chain(opt, runsOf, when = 'all') {
  const buses = (leg) => (leg.any || [leg]).flatMap((l) => runsOf(l.pat).filter((r) => r.d[l.i] != null && r.d[l.j] != null).map((r) => ({ start: r.b + r.p[l.i], t: r.b + r.p[l.i] + r.d[l.i], end: r.b + r.p[l.j] + r.d[l.j], plan: r.p[l.j] - r.p[l.i], late: r.d[l.j] > LATE })));
  const [first, ...rest] = opt.legs, next = rest.map((l) => buses(l).sort((x, y) => x.t - y.t)), out = [];
  for (const r of buses(first)) {
    if (when !== 'all' && slot(r.start) !== when) continue;
    let t = r.end, ok = true; const rides = [{ plan: r.plan / 60, real: (r.end - r.start) / 60 }], waits = [];
    rest.forEach((l, k) => {
      if (!ok) return;
      const walk = walkMin(opt.x[k]) * 60, ready = t + Math.max(MARGIN, walk), nx = next[k].find((x) => x.t >= ready);
      if (!nx || nx.t - ready > MAXWAIT || nx.end < nx.t) return (ok = false);   // no later bus seen: the watching stopped, so this one says nothing
      waits.push((nx.t - t - walk) / 60); rides.push({ plan: nx.plan / 60, real: (nx.end - nx.t) / 60 }); t = nx.end;
    });
    if (ok) out.push({ total: (t - r.start) / 60, rides, waits, late: r.late, at: (r.start + 36000) % 86400 });
  }
  if (!out.length) return null;
  const mid = (f) => Math.round(pct(asc(out.map(f)), 0.5)), total = asc(out.map((o) => o.total));
  return { n: out.length, usual: Math.round(pct(total, 0.5)), safe: Math.ceil(pct(total, 0.9)),
    rides: opt.legs.map((_, k) => ({ plan: mid((o) => o.rides[k].plan), usual: mid((o) => o.rides[k].real) })),
    waits: rest.map((_, k) => ({ usual: mid((o) => o.waits[k]), bad: Math.ceil(pct(asc(out.map((o) => o.waits[k])), 0.9)) })),
    late: rest.length ? null : Math.round((100 * out.filter((o) => o.late).length) / out.length),
    obs: out.map((o) => [o.at, o.total]) };   // each journey seen: its planned start (seconds of the Brisbane day) and the minutes from that start to the arrival
}

/** Arrive by a time of day. obs = [[planned start (seconds of the day), minutes from that start to the arrival]]; walkA, walkB in minutes; by in seconds of the day.
 *  Each planned start that was seen is judged on the journeys seen within an hour of it (all of them when fewer than `min`): the share that was quick enough.
 *  Returns, latest first: up to 2 starts that make it less often, then the latest start that makes it at least 9 times out of 10 (if any): [{ start, leave, sure (%), ok, n }], ok of the n journeys it was judged on were in time. */
export function arriveBy(obs, walkA, walkB, by, min = 4) {
  const t = asc(obs.map((o) => o[0])), starts = t.filter((x, i) => !i || x - t[i - 1] > 60), out = [];
  for (let i = starts.length - 1; i >= 0; i--) {
    const s = starts[i], room = (by - walkB * 60 - s) / 60; if (room <= 0) continue;
    const near = obs.filter((o) => Math.abs(o[0] - s) <= 3600), use = near.length >= min ? near : obs, ok = use.filter((o) => o[1] <= room).length, sure = Math.round((100 * ok) / use.length), one = { start: s, leave: s - walkA * 60, sure, ok, n: use.length };
    if (sure >= 90) { out.push(one); break; }
    if (sure > 0 && out.length < 2) out.push(one);
  }
  return out;
}

/** Put walking, riding and waiting together and order the choices: the least time door to door, when you want to be right 9 times out of 10. */
export function plans(options, runsOf, when) {
  const score = (w) => options.map((o) => { const c = chain(o, runsOf, w); return c && c.n >= MIN_SEEN ? { ...o, ...c, walkA: walkMin(o.wa), walkB: walkMin(o.wb), door: walkMin(o.wa) + c.safe + walkMin(o.wb) } : null; }).filter(Boolean);
  let rows = score(when); const wide = when !== 'all' && !rows.length;
  if (wide) rows = score('all');
  return { wide, rows: rows.sort((a, b) => a.door - b.door || a.legs.length - b.legs.length || b.n - a.n) };
}

/** Minutes between 2 buses, from their planned times at one stop (unix seconds). null when fewer than 4 buses. */
export function every(times) {
  const t = asc(times), g = []; for (let k = 1; k < t.length; k++) { const d = t[k] - t[k - 1]; if (d > 30 && d < 7200) g.push(d); }
  return g.length >= 3 ? Math.max(1, Math.round(pct(asc(g), 0.5) / 60)) : null;
}

/** A bus is `late` seconds behind at stop k. How late was a bus like that at each later stop? Uses the buses that were about as late at stop k
 *  (within `band` seconds); when fewer than `min` were, uses all buses. Each one adds what it gained or lost after stop k to today's lateness.
 *  [{ m, n, like, mid, lo, hi, late }]: minutes (middle, and the 6 in 10 around it) and the share that ended more than 5 minutes late. */
export function forecast(runs, k, late, band = 120, min = 8) {
  const out = [], stops = runs.length ? runs[0].d.length : 0;
  for (let m = k + 1; m < stops; m++) {
    const all = runs.filter((r) => r.d[k] != null && r.d[m] != null), near = all.filter((r) => Math.abs(r.d[k] - late) <= band), use = near.length >= min ? near : all;
    if (use.length < MIN_SEEN) continue;
    const x = asc(use.map((r) => late + r.d[m] - r.d[k])), r1 = (v) => Math.round(v / 6) / 10;
    out.push({ m, n: use.length, like: use === near, mid: r1(pct(x, 0.5)), lo: r1(pct(x, 0.2)), hi: r1(pct(x, 0.8)), late: Math.round((100 * x.filter((v) => v > LATE).length) / x.length) });
  }
  return out;
}

// ---- catching one bus at one stop
const EARLY = -60, m1 = (v) => Math.round(v / 6) / 10;   // early: more than 1 minute ahead; m1: seconds to minutes with 1 decimal

/** The typical bus of one time of day: the runs whose time at stop `a` falls in `when`, and for each stop [middle, low, high, seen] in minutes late
 *  (the middle bus and the 6 in 10 around it), or null where fewer than `min` were seen. */
export function typical(runs, a, when, min = 4) {
  const use = runs.filter((r) => r.p[a] != null && slot(r.b + r.p[a]) === when), stops = runs.length ? runs[0].d.length : 0, out = [];
  for (let i = 0; i < stops; i++) { const d = asc(use.filter((r) => r.d[i] != null).map((r) => r.d[i])); out.push(d.length >= min ? [m1(pct(d, 0.5)), m1(pct(d, 0.2)), m1(pct(d, 0.8)), d.length] : null); }
  return { n: use.length, runs: use, stops: out };
}

/** How often is the bus on time at stop k? Of the buses seen there at this time of day (all day when fewer than `min` were seen then):
 *  the share over 5 minutes late, the share over 1 minute early, the rest on time; the middle lateness and what 9 in 10 stayed under (minutes). */
export function catchAt(runs, k, when, min = 8) {
  const all = runs.filter((r) => r.d[k] != null), part = all.filter((r) => slot(r.b + r.p[k]) === when), use = part.length >= min ? part : all;
  if (use.length < MIN_SEEN) return null;
  const d = asc(use.map((r) => r.d[k])), share = (f) => Math.round((100 * d.filter(f).length) / d.length), late = share((v) => v > LATE), early = share((v) => v < EARLY);
  return { n: d.length, wide: use !== part, late, early, ok: 100 - late - early, mid: m1(pct(d, 0.5)), by: m1(pct(d, 0.9)) };
}

/** The timetable at stop k as far as it was seen: the planned times of the watched runs, as seconds after midnight in Brisbane. */
export function timetable(runs, k) {
  const t = asc(runs.filter((r) => r.p[k] != null).map((r) => (r.b + r.p[k] + 36000) % 86400));
  return t.filter((x, i) => !i || x - t[i - 1] > 60);
}
/** The next `n` planned times from `now` on (epoch seconds), running into tomorrow when today has no more. */
export function nextPlanned(times, now, n = 2) {
  const day = now - ((now + 36000) % 86400), out = [];
  for (let add = 0; add <= 86400 && out.length < n; add += 86400) for (const x of times) { if (day + add + x >= now && out.length < n) out.push(day + add + x); }
  return out;
}

/** The buses on the road now that still have to reach stop k: when each is expected there. live = [{ k: its next stop, late: seconds late there, due: when it is expected there }],
 *  t = planned seconds from the first stop. From its next stop on, the timetable is followed and the bus keeps or changes its lateness the way buses that were
 *  about as late there did (forecast). [{ eta, plan, late (minutes), chance (% over 5 min late, or null), away (stops) }], soonest first. */
export function arrivals(runs, t, live, k, now) {
  const out = [];
  for (const v of live) {
    if (v.due == null || v.k > k) continue;
    if (v.k === k) { out.push({ eta: v.due, plan: v.due - v.late, late: m1(v.late), chance: null, away: 0 }); continue; }
    const f = forecast(runs, v.k, v.late).find((x) => x.m === k), plan = v.due - v.late + t[k] - t[v.k], late = f ? f.mid : m1(v.late);
    out.push({ eta: Math.round(plan + late * 60), plan, late, chance: f ? f.late : null, away: k - v.k });
  }
  return out.filter((x) => x.eta >= now - 60).sort((a, b) => a.eta - b.eta);
}
