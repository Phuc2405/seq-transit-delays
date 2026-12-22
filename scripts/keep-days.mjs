// Writes one small file for each finished day that has none yet: SEQ_KEEP/days/2026-12-21.json. A file that is there is never changed.
//   SEQ_DATA=store SEQ_KEEP=history node scripts/keep-days.mjs
// A day is finished at 6:00 the next morning (Brisbane time), when its last trips past midnight are over.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { pathToFileURL } from 'node:url';
import { dayOf, sumUp } from '../lib/history.js';

const DIR = process.env.SEQ_DATA, KEEP = process.env.SEQ_KEEP, LIB = path.resolve(import.meta.dirname, '../lib');
if (!DIR || !KEEP) { console.error('Set SEQ_DATA (the saved rows) and SEQ_KEEP (where the days are kept)'); process.exit(1); }
const TEXT = new Set(['date', 'trip', 'route', 'stop', 'start', 'vehicle']), all = fs.readdirSync(DIR);
function rows(kind, date) {
  const f = all.find((x) => x === `${kind}-${date}.csv` || x === `${kind}-${date}.csv.gz`); if (!f) return [];
  const b = fs.readFileSync(path.join(DIR, f)), [h, ...l] = (f.endsWith('.gz') ? zlib.gunzipSync(b) : b).toString('utf8').split('\n'), c = h.split(',');
  return l.filter(Boolean).map((x) => x.split(',')).filter((v) => v.length === c.length).map((v) => Object.fromEntries(c.map((k, i) => [k, TEXT.has(k) ? v[i] : v[i] === '' ? null : +v[i]])));
}
const names = async (f) => { const p = path.join(DIR, 'lib', f); return (await import(pathToFileURL(fs.existsSync(p) ? path.resolve(p) : path.join(LIB, f)))).default; };   // the names of the stored timetable, when there is one
const next = (d) => new Date(Date.parse(d + 'T00:00Z') + 864e5).toISOString().slice(0, 10);

const out = path.join(KEEP, 'days'); fs.mkdirSync(out, { recursive: true });
const due = all.map((f) => /^stops-(\d{4}-\d\d-\d\d)\.csv(\.gz)?$/.exec(f)?.[1]).filter((d) => d && Date.now() >= Date.parse(next(d) + 'T06:00:00+10:00') && !fs.existsSync(path.join(out, d + '.json'))).sort();
if (!due.length) { console.log('every finished day is already kept'); process.exit(0); }
const [stops, routes] = [await names('stops.js'), await names('routes.js')];
const info = Object.assign({}, ...all.filter((f) => f.endsWith('.trips.json')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))));
for (const date of new Set(due)) {
  const both = (kind) => [...rows(kind, date), ...rows(kind, next(date))], d = dayOf({ date, rows: both('stops'), ended: both('trips'), polls: both('polls'), info, stops, routes });
  const { routes: r, roads, ...head } = d, line = (o) => Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);   // one route or road on a line: easy to read and to compare
  fs.writeFileSync(path.join(out, date + '.json'), `{${line(head).join(',\n')},\n"routes":{\n${line(r).join(',\n')}\n},\n"roads":[\n${roads.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`);
  console.log(date, JSON.stringify({ ...sumUp([d]), watched: d.read.watched, routes: Object.keys(r).length, roads: roads.length }));
}
