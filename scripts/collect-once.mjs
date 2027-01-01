// One look at the Translink feed, for a job that starts every few minutes and keeps nothing running (GitHub Actions).
// collect.mjs is the same reader for a computer that stays on. Both write the same rows and files.
//   SEQ_DATA=store node scripts/collect-once.mjs
// Kept in SEQ_DATA between looks: state.json.gz (trips under way), the day's CSV files, the timetable summaries, and
// lib/ (route and stop names of that timetable, and of routes and stops that left it in the last 22 days: gone-names.json). Days older than 21 are deleted.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { Tracker, parseTrips, parseTracked } from '../lib/track.js';
import { outdated } from '../lib/history.js';

const DIR = process.env.SEQ_DATA && path.resolve(process.env.SEQ_DATA), LIB = path.resolve(import.meta.dirname, '../lib');
if (!DIR) { console.error('SEQ_DATA is not set: say where the data of this reader is kept'); process.exit(1); }
const BASE = 'https://gtfsrt.api.translink.com.au/', WEEK = 7 * 864e5, KEEP_DAYS = 21;
const COLS = {
  stops: ['date', 'trip', 'route', 'seq', 'stop', 'planned', 'arr', 'dep', 'early', 'lead', 'live', 'skipped'],
  trips: ['date', 'trip', 'route', 'start', 'vehicle', 'state', 'first', 'last', 'polls', 'live', 'passed'],
  polls: ['time', 'feed', 'trips', 'tracked', 'kb']
};
const STATE = path.join(DIR, 'state.json.gz');
const day = (ms = Date.now()) => new Date(ms + 36e6).toISOString().slice(0, 10);   // Brisbane: UTC+10, no summer time
fs.mkdirSync(DIR, { recursive: true });

function save(kind, rows) {
  if (!rows.length) return;
  const f = path.join(DIR, `${kind}-${day()}.csv`), c = COLS[kind];
  fs.appendFileSync(f, (fs.existsSync(f) ? '' : c.join(',') + '\n') + rows.map((r) => c.map((k) => r[k] ?? '').join(',')).join('\n') + '\n');
}
async function feed(name) {
  const r = await fetch(BASE + 'api/realtime/SEQ/' + name, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
async function tidy() {   // pack the days that are over, drop the ones the analysis no longer reads
  const old = day(Date.now() - (KEEP_DAYS + 1) * 864e5);
  for (const f of fs.readdirSync(DIR)) {
    const m = /^(stops|trips|polls)-(\d{4}-\d\d-\d\d)\.csv(\.gz)?$/.exec(f); if (!m) continue;
    const p = path.join(DIR, f);
    if (m[2] < old) fs.rmSync(p);
    else if (!m[3] && m[2] !== day()) { await pipeline(fs.createReadStream(p), zlib.createGzip(), fs.createWriteStream(p + '.gz')); fs.rmSync(p); }
  }
}
async function schedule() {   // the timetable, at most once a week: names for lib/, and each trip's direction and shape for the analysis
  const have = fs.readdirSync(DIR).filter((f) => /^schedule-.*\.trips\.json$/.test(f)).sort().pop();
  if (have && Date.now() - Date.parse(have.slice(9, 19)) < WEEK) return;
  const zip = path.join(DIR, `schedule-${day()}.zip`), r = await fetch(BASE + 'GTFS/SEQ_GTFS.zip', { signal: AbortSignal.timeout(180_000) });
  if (!r.ok) throw new Error('schedule ' + r.status);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(zip));
  execFileSync(process.env.PYTHON || 'python3', [path.resolve(import.meta.dirname, 'build_schedule.py'), zip], { stdio: 'inherit' });
  fs.rmSync(zip);
  fs.mkdirSync(path.join(DIR, 'lib'), { recursive: true });
  for (const f of ['routes.js', 'stops.js']) fs.copyFileSync(path.join(LIB, f), path.join(DIR, 'lib', f));
  // trip numbers change with the timetable: an older one stays while trips seen under it are still counted, or they would lose their direction and sign
  const old = day(Date.now() - (KEEP_DAYS + 1) * 864e5); for (const f of outdated(fs.readdirSync(DIR), old)) fs.rmSync(path.join(DIR, f));
  console.log('timetable refreshed');
}

const stored = () => { for (const f of ['routes.js', 'stops.js']) { const p = path.join(DIR, 'lib', f); if (fs.existsSync(p)) fs.copyFileSync(p, path.join(LIB, f)); } };
stored();   // a new timetable is added to the stored names, so a route that left it keeps its name while its trips are still counted (build_schedule.py)
try { await schedule(); } catch (e) { console.error('timetable not refreshed: ' + e.message); }
stored();   // the analysis that follows reads the names of the stored timetable

const was = fs.existsSync(STATE) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(STATE)).toString('utf8')) : null;
const [tu, vp] = await Promise.all([feed('TripUpdates'), feed('VehiclePositions')]);
const { time, trips } = parseTrips(tu), tracked = parseTracked(vp), now = time || Math.floor(Date.now() / 1000);
if (was && now <= was.at) { console.log('the feed has not changed since the last look'); process.exit(0); }
const tracker = Tracker.from(was?.tracker), gap = was ? now - was.at : 30;
const { stops, ended } = tracker.update(trips, tracked, now, gap);
save('stops', stops); save('trips', ended);
save('polls', [{ time: Math.floor(Date.now() / 1000), feed: now, trips: trips.length, tracked: tracked.size, kb: Math.round((tu.length + vp.length) / 1024) }]);
fs.writeFileSync(STATE, zlib.gzipSync(JSON.stringify({ at: now, tracker })));
await tidy();
console.log(JSON.stringify({ at: new Date(now * 1000).toISOString(), gap, trips: trips.length, tracked: tracked.size, stops: stops.length, ended: ended.length }));
