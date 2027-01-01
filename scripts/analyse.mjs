// data/*.csv -> public/data/:
//   report.json     what was watched, and the list of views
//   scope/ID.json   one view: one kind of vehicle (bus, train, ferry, tram) and, for buses, one area or all of them
//   names.json      every route and stop name of the timetable, for the vehicles on the road now (api/live.js)
//   routes.json     the list of stop patterns, stops.json their stops, route/N.json one pattern with each run (read when it is picked)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import * as A from '../lib/analyse.js'; import { daysToUse, hoursRead, twoWeeks, watched } from '../lib/history.js'; import stops from '../lib/stops.js'; import routes from '../lib/routes.js';
const ROOT = path.resolve(import.meta.dirname, '..'), DIR = process.env.SEQ_DATA || path.join(ROOT, 'data'), OUT = process.env.SEQ_OUT || path.join(ROOT, 'public/data'), KEEP_DAYS = 21;
const MODES = ['bus', 'train', 'ferry', 'tram'];
const TEXT = new Set(['date', 'trip', 'route', 'stop', 'start', 'vehicle']);
function rows(f) {
  const b = fs.readFileSync(path.join(DIR, f)), [h, ...l] = (f.endsWith('.gz') ? zlib.gunzipSync(b) : b).toString('utf8').split('\n'), c = h.split(',');
  return l.filter(Boolean).map((x) => x.split(',')).filter((v) => v.length === c.length).map((v) => Object.fromEntries(c.map((k, i) => [k, TEXT.has(k) ? v[i] : v[i] === '' ? null : +v[i]])));
}
const all = fs.readdirSync(DIR), files = (kind) => all.filter((f) => f.startsWith(kind + '-') && /\.csv(\.gz)?$/.test(f)).sort().slice(-KEEP_DAYS);
const info = Object.assign({}, ...all.filter((f) => f.endsWith('.trips.json')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))));
const shapes = Object.assign({}, ...all.filter((f) => f.endsWith('.shapes.json')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))));
const shapeOf = (s) => { const n = new Map(); for (const x of s.links[0].seen) { const k = info[x.t.id]?.[2]; if (k) n.set(k, (n.get(k) || 0) + 1); } return shapes[[...n].sort((a, b) => b[1] - a[1])[0]?.[0]]; };

// when was the feed read, day by day (Brisbane time)
const polls = new Map(files('polls').map((f) => [f.slice(6, 16), rows(f).map((p) => p.time)])), pollTimes = [...polls.values()].flat();
// how the feed was read lately: seconds between 2 looks (middle value of the last 12), and the share of the latest day's stop times
// that were last seen more than a minute before the vehicle was due (a forecast, not a measured arrival)
const gaps = pollTimes.slice(-13).map((t, i, a) => t - a[i - 1]).slice(1).sort((a, b) => a - b), gap = gaps.length ? gaps[gaps.length >> 1] : 30;
const latest = files('stops').at(-1), leads = latest ? rows(latest).map((r) => r.lead).filter((x) => x != null) : [];
const fore = leads.length ? Math.round(100 * leads.filter((x) => x > 60).length / leads.length) : 0;
const { days, whole: fullDays, today, kind } = daysToUse(polls);

const modeOf = (route) => routes[route]?.[2] || 'bus', short = (route) => routes[route]?.[0] || route, name = (r) => [short(r), routes[r]?.[1] || ''];
const trips = A.tripsOf(days.flatMap((d) => files('stops').filter((f) => f.includes(d)).flatMap(rows)));
const ended = days.flatMap((d) => files('trips').filter((f) => f.includes(d)).flatMap(rows)), whole = ended.filter(A.watchedWhole);
const byMode = Object.fromEntries(MODES.map((m) => [m, trips.filter((t) => modeOf(t.route) === m)]));
// trains, ferries and trams were added after the buses: each kind counts its hours from the first poll in which one of its trips was listed
// (not from its first stop: the train feed also lists the stops a train passed before we started to watch)
const since = Object.fromEntries(MODES.map((m) => [m, Infinity])); for (const t of ended) { const m = modeOf(t.route); if (t.first < since[m]) since[m] = t.first; }
const seen = (m, d) => polls.get(d).filter((t) => t >= since[m] - 60), r1 = (x) => Math.round(x * 10) / 10;
const hoursOf = (m) => r1(hoursRead(days.flatMap((d) => seen(m, d))));
// a whole day counts for a kind of vehicle when that kind was already watched at 5:00 that morning (Brisbane time)
const daysOf = (m) => fullDays.filter((d) => Date.parse(d + 'T05:00:00+10:00') / 1000 >= since[m] - 900).length;
// for "per weekday": the days as a number, with the one still going on counted for the part that was read
const lengthOf = (m) => Math.round(100 * days.reduce((s, d) => s + watched(d, seen(m, d)), 0) / 1080) / 100;

// a bus route belongs to the area where most of its stops were passed; a road piece to the area it lies in
const routeArea = A.routeAreas(byMode.bus, stops, (t) => short(t.route));
const inScope = (m, a, route) => modeOf(route) === m && (a === 'all' || routeArea.get(short(route)) === a);

// every section, not only the worst ones: the page can then show all the pieces of one route
const secs = {};
for (const m of MODES) secs[m] = A.sectionsOf(A.linksOf(byMode[m], m !== 'bus'), stops, Infinity).filter((s) => s.lost >= 60).map((s) => ({ ...A.sectionReport(s, stops, routes), path: A.pathOf(s.A, s.B, shapeOf(s)), area: A.areaOf(s.A) }));

// well known places offered first in the A to B search; any stop name or a point on the map works too
const PLACES = [
  { id: 'City', at: A.CITY }, { id: 'Upper Mt Gravatt', at: [-27.5615, 153.0815] }, { id: 'Chermside', at: [-27.3858, 153.0312] }, { id: 'Indooroopilly', at: [-27.5003, 152.9735] },
  { id: 'Carindale', at: [-27.5022, 153.1023] }, { id: 'UQ St Lucia', at: [-27.4975, 153.0165] }, { id: 'Eight Mile Plains', at: [-27.5815, 153.1000] }, { id: 'Browns Plains', at: [-27.6620, 153.0420] }];
const lives = A.livesOf(trips, info, stops).map((l) => ({ ...l, mode: modeOf(l.route), area: modeOf(l.route) === 'bus' ? routeArea.get(short(l.route)) || 'brisbane' : 'all' }));
const longOf = {}, mainOf = {};   // mainOf: for each route, the stop pattern with the most runs, to open stop by stop
for (const id in routes) longOf[routes[id][2] + '|' + routes[id][0]] ??= routes[id][1];
lives.forEach((l, n) => { const k = l.mode + '|' + short(l.route); if (!mainOf[k] || l.trips > mainOf[k].trips) mainOf[k] = { trips: l.trips, kind: l.kind, n }; });
const plain = (s) => s.replace(/,? (stop|platform) [\w/]+$/i, '');

// the last 14 kept days (scripts/keep-days.mjs), for "this week against the week before"; without SEQ_KEEP the page leaves that block out
const KEPT = process.env.SEQ_KEEP && path.join(process.env.SEQ_KEEP, 'days');
const kept = KEPT && fs.existsSync(KEPT) ? fs.readdirSync(KEPT).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(-14).map((f) => JSON.parse(fs.readFileSync(path.join(KEPT, f), 'utf8'))) : [];

function scope(m, a) {
  const ts = byMode[m].filter((t) => inScope(m, a, t.route)), bunch = A.bunches(ts, info), wh = whole.filter((t) => inScope(m, a, t.route));
  const top = lives.find((l) => l.mode === m && (a === 'all' || l.area === a)), end = (id) => ({ id: plain(stops[id][0]), at: stops[id].slice(1) });
  const home = m === 'bus' && (a === 'all' || a === 'brisbane');
  const places = home ? PLACES : top ? [end(top.ids[0]), end(top.ids.at(-1))] : [];
  return {
    id: m + '-' + a, mode: m, area: a, trips: ts.length, visits: ts.reduce((s, t) => s + t.stops.length, 0), hours: hoursOf(m), dayCount: daysOf(m), len: lengthOf(m),
    sections: a === 'all' ? secs[m] : secs[m].filter((s) => s.area === a), places, start: home ? ['Upper Mt Gravatt', 'City'] : places.map((p) => p.id),
    rank: A.routeScores(ts, (t) => short(t.route)).map((r) => ({ ...r, long: longOf[m + '|' + r.route] || '', kind: mainOf[m + '|' + r.route]?.kind || null, n: mainOf[m + '|' + r.route]?.n ?? null })),
    net: A.network(ts), bunch: { pairs: bunch.pairs, routes: bunch.routes.slice(0, 10).map(([r, n]) => [...name(r), n]) }, promise: A.promise(ts),
    silent: { trips: wh.length, none: wh.filter((t) => !t.live).length },
    weeks: twoWeeks(kept, (k, r) => k.startsWith(m + '|') && (a === 'all' || r.area === a))
  };
}
const scopes = MODES.flatMap((m) => (m === 'bus' ? ['brisbane', ...A.AREAS.slice(1).map((x) => x[0]), 'all'] : ['all']).map((a) => scope(m, a)));
const report = {
  made: Math.floor(Date.now() / 1000), first: polls.get(days[0])[0], last: polls.get(days.at(-1)).at(-1), gap, fore, days, dayCount: fullDays.length, today, kind, hours: r1(hoursRead(days.flatMap((d) => polls.get(d)))),
  city: A.CITY, inner: A.INNER, areas: A.AREAS, scopes: scopes.map(({ id, mode, area, trips: n, hours }) => ({ id, mode, area, trips: n, hours }))
};
const fresh = (d) => { const p = path.join(OUT, d); fs.rmSync(p, { recursive: true, force: true }); fs.mkdirSync(p, { recursive: true }); return p; };
fs.mkdirSync(OUT, { recursive: true });
const sc = fresh('scope'); for (const s of scopes) fs.writeFileSync(path.join(sc, s.id + '.json'), JSON.stringify(s));
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report));
fs.writeFileSync(path.join(OUT, 'names.json'), JSON.stringify({ routes, stops: Object.fromEntries(Object.entries(stops).map(([id, s]) => [id, s[0]])) }));
const one = fresh('route');
lives.forEach(({ shape, ids, route, ...l }, n) => fs.writeFileSync(path.join(one, n + '.json'), JSON.stringify({ ...l, short: name(route)[0], long: name(route)[1], at: ids.map((id) => stops[id]?.slice(1) || null), path: shapes[shape] || null })));
// t: the timetable of the pattern, seconds from its first stop (the middle of what its runs had planned from stop to stop)
const clockOf = (l) => { const t = [0]; for (let k = 1; k < l.ids.length; k++) { const g = l.runs.filter((r) => r.p[k] != null && r.p[k - 1] != null).map((r) => r.p[k] - r.p[k - 1]).sort((a, b) => a - b); t.push(t[k - 1] + (g.length ? g[(g.length - 1) >> 1] : 90)); } return t; };
fs.writeFileSync(path.join(OUT, 'routes.json'), JSON.stringify(lives.map((l, n) => ({ n, mode: l.mode, area: l.area, short: name(l.route)[0], head: l.head, dir: l.dir, trips: l.trips, kind: l.kind, ids: l.ids, t: clockOf(l) }))));
fs.writeFileSync(path.join(OUT, 'stops.json'), JSON.stringify(Object.fromEntries([...new Set(lives.flatMap((l) => l.ids))].filter((id) => stops[id]).map((id) => [id, stops[id]]))));
console.log(JSON.stringify({ ...report, areas: undefined, lives: lives.length, scopes: scopes.map((s) => `${s.id}: ${s.trips} trips, ${s.rank.length} routes, ${s.sections.length} pieces, ${s.hours} h`) }, null, 1));
