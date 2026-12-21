// Turns the three Translink feeds into the answer on the page. No network here, so it can be tested.
import { read, sub, text, num } from './protobuf.js';

export const LATE = 300;          // seconds: "late" is more than 5 minutes behind at the next stop
export const VERY_LATE = 600;     // more than 10 minutes
const STALE = 300;                // a vehicle not heard from for 5 minutes is left out
const BUNCH_PLANNED = 300, BUNCH_NOW = 120;  // planned 5 minutes or more apart, now less than 2

const entities = (buf) => read(buf)[2] || [];

/** One trip: its route, whether it is cancelled, and the stops still ahead with time and delay. */
function trips(buf, now) {
  const out = new Map();
  let cancelled = 0;
  for (const e of entities(buf)) {
    const u = sub(read(e), 3), t = sub(u, 1);
    if (num(t, 4) === 3) { cancelled++; continue; }
    const ahead = [];
    for (const s of u[2] || []) {
      const st = read(s), dep = sub(st, 3), arr = sub(st, 2), ev = num(dep, 2) ? dep : arr, time = num(ev, 2);
      if (time && time >= now) ahead.push({ stop: text(st, 4), time, delay: num(ev, 1) ?? 0 });
    }
    out.set(text(t, 1), { route: text(t, 5), ahead });
  }
  return { out, cancelled };
}

function alerts(buf, now) {
  const list = [];
  for (const e of entities(buf)) {
    const a = sub(read(e), 5);
    const periods = (a[1] || []).map(read);
    if (periods.length && !periods.some((p) => (num(p, 1) ?? 0) <= now && now <= (num(p, 2) || Infinity))) continue;
    const title = a[10] ? text(sub(sub(a, 10), 1), 1) : '';
    const routes = [...new Set((a[5] || []).map((x) => text(read(x), 2)).filter(Boolean))];
    if (title) list.push({ title, routes });
  }
  return list;
}

/** Two buses of one route that were planned well apart and will now reach the same stop together. */
export function bunched(list) {
  const pairs = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const b = new Map(list[j].ahead.slice(0, 10).map((s) => [s.stop, s]));
      const s = list[i].ahead.slice(0, 10).find((x) => b.has(x.stop));
      if (!s) continue;
      const o = b.get(s.stop);
      const gap = Math.abs(s.time - o.time), planned = Math.abs((s.time - s.delay) - (o.time - o.delay));
      if (planned >= BUNCH_PLANNED && gap < BUNCH_NOW) pairs.push({ a: list[i].id, b: list[j].id, stop: s.stop, gap, planned });
    }
  }
  return pairs;
}

const min = (s) => Math.round(s / 60);

function reason(r) {
  const n = r.late.length, worst = r.late[0];
  if (n === 1) return r.running === 1 ? `The only vehicle running is ${min(worst.delay)} min late.` : `1 of ${r.running} vehicles is late, by ${min(worst.delay)} min. The rest of the route is fine.`;
  if (n / r.running >= 0.6) return `${n} of ${r.running} vehicles are late: the whole route is slow, not one driver.`;
  return `${n} of ${r.running} vehicles are late, the worst by ${min(worst.delay)} min.`;
}

export function summarise({ vehicles: vp, trips: tu, alerts: al }, routes, stops, now = Date.now() / 1000) {
  const { out: trip, cancelled } = trips(tu, now);
  const notes = alerts(al, now);
  const vehicles = [];
  for (const e of entities(vp)) {
    const v = sub(read(e), 4), t = sub(v, 1), pos = sub(v, 2), tr = trip.get(text(t, 1));
    const lat = num(pos, 1), lon = num(pos, 2), seen = num(v, 5) ?? 0;
    if (lat == null || lon == null || now - seen > STALE) continue;
    const route = text(t, 5), [short, long, mode] = routes[route] || [route.split('-')[0], '', 'bus'];
    const next = tr?.ahead[0];
    vehicles.push({ id: text(sub(v, 8), 1) || text(t, 1), route, short, long, mode, lat: +lat.toFixed(5), lon: +lon.toFixed(5),
      delay: next ? next.delay : null, next: next ? stops[next.stop]?.[0] || '' : '', due: next ? next.time : null, ahead: tr?.ahead || [] });   // due: when it is expected at that next stop
  }
  const groups = new Map();
  for (const v of vehicles) {
    if (v.delay == null) continue;
    const g = groups.get(v.route) || { route: v.route, short: v.short, long: v.long, mode: v.mode, running: 0, late: [], all: [] };
    g.running++; g.all.push(v); if (v.delay > LATE) g.late.push(v);
    groups.set(v.route, g);
  }
  const late = [], bunches = [];
  for (const g of groups.values()) {
    if (g.mode === 'bus') for (const b of bunched(g.all)) bunches.push({ route: g.route, short: g.short, long: g.long, stop: stops[b.stop]?.[0] || '', gap: b.gap, planned: b.planned, ids: [b.a, b.b] });
    if (!g.late.length) continue;
    g.late.sort((a, b) => b.delay - a.delay);
    late.push({ route: g.route, short: g.short, long: g.long, mode: g.mode, running: g.running, late: g.late.length,
      minutes: g.late.reduce((s, v) => s + min(v.delay), 0), worst: min(g.late[0].delay), where: g.late[0].next, reason: reason(g),
      alerts: notes.filter((n) => n.routes.includes(g.route)).map((n) => n.title) });
  }
  late.sort((a, b) => b.minutes - a.minutes || b.worst - a.worst);
  const known = vehicles.filter((v) => v.delay != null);
  const modes = ['bus', 'train', 'tram', 'ferry'].map((m) => { const k = known.filter((v) => v.mode === m); return { mode: m, running: k.length, late: k.filter((v) => v.delay > LATE).length }; });
  return {
    time: num(sub(read(tu), 1), 3) || Math.round(now), running: known.length, late: known.filter((v) => v.delay > LATE).length, cancelled, modes,
    routes: late, bunches: bunches.sort((a, b) => b.planned - a.planned), alerts: notes.map((n) => ({ title: n.title, routes: [...new Set(n.routes.map((r) => routes[r]?.[0] || r))].slice(0, 8) })),
    vehicles: vehicles.map(({ ahead, ...v }) => v)
  };
}
