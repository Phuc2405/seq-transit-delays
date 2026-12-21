// Saves what really happened to every bus, train, ferry and tram in South East Queensland, one line per vehicle per stop.
// The kind of vehicle is not saved: it follows from the route (lib/routes.js).
//   start: thu-thap.bat      stop: dung-thu-thap.bat
// Files in data/: stops-DATE.csv (a vehicle at a stop), trips-DATE.csv (whole trips), polls-DATE.csv (proof of when we were watching).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { spawn, execFile } from 'node:child_process';
import { Tracker, parseTrips, parseTracked } from '../lib/track.js';

if (process.argv.includes('--background')) {   // no window, and it keeps running after the caller closes
  spawn(process.execPath, [import.meta.filename], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
  process.exit(0);
}

const DIR = path.resolve(import.meta.dirname, '../data'), EVERY = 30_000, WEEK = 7 * 864e5;
const BASE = 'https://gtfsrt.api.translink.com.au/';
const COLS = {
  stops: ['date', 'trip', 'route', 'seq', 'stop', 'planned', 'arr', 'dep', 'early', 'lead', 'live', 'skipped'],
  trips: ['date', 'trip', 'route', 'start', 'vehicle', 'state', 'first', 'last', 'polls', 'live', 'passed'],
  polls: ['time', 'feed', 'trips', 'tracked', 'kb']
};
const LOCK = path.join(DIR, 'running.pid'), STOP = path.join(DIR, 'stop');
const day = (ms = Date.now()) => new Date(ms + 36e6).toISOString().slice(0, 10);   // Brisbane: UTC+10, no summer time
const log = (m) => fs.appendFileSync(path.join(DIR, 'log.txt'), `${new Date().toISOString()} ${m}\n`);

fs.mkdirSync(DIR, { recursive: true });
if (fs.existsSync(LOCK)) {
  const pid = Number(fs.readFileSync(LOCK, 'utf8'));
  try { process.kill(pid, 0); console.log('already running, pid', pid); process.exit(0); } catch { /* left over from a switched off computer */ }
}
fs.writeFileSync(LOCK, String(process.pid)); fs.rmSync(STOP, { force: true });

function save(kind, rows) {
  if (!rows.length) return;
  const f = path.join(DIR, `${kind}-${day()}.csv`), c = COLS[kind];
  fs.appendFileSync(f, (fs.existsSync(f) ? '' : c.join(',') + '\n') + rows.map((r) => c.map((k) => r[k] ?? '').join(',')).join('\n') + '\n');
}

async function packOld() {
  for (const f of fs.readdirSync(DIR)) {
    if (!/^(stops|trips|polls)-.*\.csv$/.test(f) || f.includes(day())) continue;
    const p = path.join(DIR, f);
    await pipeline(fs.createReadStream(p), zlib.createGzip(), fs.createWriteStream(p + '.gz')); fs.rmSync(p);
  }
}

async function schedule() {   // the timetable is needed to know which trips should have run; keep at most one copy a week
  const have = fs.readdirSync(DIR).filter((f) => /^schedule-.*\.zip$/.test(f)).sort().pop();
  if (have && Date.now() - Date.parse(have.slice(9, 19)) < WEEK) return;
  const f = path.join(DIR, `schedule-${day()}.zip`), r = await fetch(BASE + 'GTFS/SEQ_GTFS.zip', { signal: AbortSignal.timeout(180_000) });
  if (!r.ok) throw new Error('schedule ' + r.status);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(f + '.part')); fs.renameSync(f + '.part', f); log('schedule saved');
  execFile('python', [path.join(DIR, '../scripts/build_schedule.py'), f], { windowsHide: true }, (e) => { if (e) log('names not rebuilt: ' + e.message.slice(0, 200)); });
}

let bytes = 0;
async function feed(name) {
  const r = await fetch(BASE + 'api/realtime/SEQ/' + name, { signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  bytes += Number(r.headers.get('content-length')) || 0;
  return Buffer.from(await r.arrayBuffer());
}

const tracker = new Tracker();
let today = '', fails = 0, lastFeed = 0, reported = Date.now();
function report() {   // refresh the page's numbers every 20 minutes, in its own process so saving never waits
  reported = Date.now();
  execFile(process.execPath, ['--max-old-space-size=4096', path.join(DIR, '../scripts/analyse.mjs')], { windowsHide: true, timeout: 300_000, maxBuffer: 1e7 }, (e) => { if (e) log('report failed: ' + e.message.slice(0, 200)); });
}
async function poll() {
  bytes = 0;
  const [tu, vp] = await Promise.all([feed('TripUpdates'), feed('VehiclePositions')]);   // all kinds of vehicle in one feed (until 22 Dec 2026 this read /Bus only)
  const { time, trips } = parseTrips(tu), tracked = parseTracked(vp), now = time || Math.floor(Date.now() / 1000);
  if (now === lastFeed) return;
  lastFeed = now;
  const { stops, ended } = tracker.update(trips, tracked, now);
  save('stops', stops); save('trips', ended);
  save('polls', [{ time: Math.floor(Date.now() / 1000), feed: now, trips: trips.length, tracked: tracked.size, kb: Math.round(bytes / 1024) }]);
}

log(`start pid ${process.pid}`);
const leave = () => { log('stop'); fs.rmSync(LOCK, { force: true }); fs.rmSync(STOP, { force: true }); process.exit(0); };
process.on('SIGINT', leave); process.on('SIGTERM', leave);
for (;;) {
  const t0 = Date.now();
  try { await poll(); if (fails) log(`back after ${fails} failed polls`); fails = 0; } catch (e) { if (!fails++) log('poll failed: ' + e.message); }
  if (today !== day()) { today = day(); try { await packOld(); await schedule(); } catch (e) { log('daily job failed: ' + e.message); } }
  if (Date.now() - reported > 1_200_000) report();
  const wait = Math.max(1000, EVERY * Math.min(10, 1 + fails) - (Date.now() - t0));   // slower when Translink does not answer
  for (let w = 0; w < wait; w += 1000) { if (fs.existsSync(STOP)) leave(); await new Promise((r) => setTimeout(r, 1000)); }
}
