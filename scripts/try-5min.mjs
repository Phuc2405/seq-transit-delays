// An experiment, not part of the page: reads the same Translink feed as collect.mjs but only once every 5 minutes,
// into data-5min/, so the two sets of numbers can be compared (asked 22 Dec 2026: could a free 5-minute job replace the PC?).
//   start: node scripts/try-5min.mjs --background      stop: create the file data-5min/stop (it also stops by itself after 26 hours)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Tracker, parseTrips, parseTracked } from '../lib/track.js';

if (process.argv.includes('--background')) {
  spawn(process.execPath, [import.meta.filename], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
  process.exit(0);
}
const DIR = path.resolve(import.meta.dirname, '../data-5min'), EVERY = 300_000, UNTIL = Date.now() + 26 * 3600e3;
const BASE = 'https://gtfsrt.api.translink.com.au/api/realtime/SEQ/';
const COLS = {
  stops: ['date', 'trip', 'route', 'seq', 'stop', 'planned', 'arr', 'dep', 'early', 'lead', 'live', 'skipped'],
  trips: ['date', 'trip', 'route', 'start', 'vehicle', 'state', 'first', 'last', 'polls', 'live', 'passed'],
  polls: ['time', 'feed', 'trips', 'tracked', 'kb']
};
const LOCK = path.join(DIR, 'running.pid'), STOP = path.join(DIR, 'stop');
const day = (ms = Date.now()) => new Date(ms + 36e6).toISOString().slice(0, 10);
const log = (m) => fs.appendFileSync(path.join(DIR, 'log.txt'), `${new Date().toISOString()} ${m}\n`);
fs.mkdirSync(DIR, { recursive: true });
if (fs.existsSync(LOCK)) { try { process.kill(Number(fs.readFileSync(LOCK, 'utf8')), 0); console.log('already running'); process.exit(0); } catch { /* stale */ } }
fs.writeFileSync(LOCK, String(process.pid)); fs.rmSync(STOP, { force: true });
const save = (kind, rows) => {
  if (!rows.length) return;
  const f = path.join(DIR, `${kind}-${day()}.csv`), c = COLS[kind];
  fs.appendFileSync(f, (fs.existsSync(f) ? '' : c.join(',') + '\n') + rows.map((r) => c.map((k) => r[k] ?? '').join(',')).join('\n') + '\n');
};
const feed = async (name) => { const r = await fetch(BASE + name, { signal: AbortSignal.timeout(12_000) }); if (!r.ok) throw new Error(`${name} ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
const tracker = new Tracker();
const leave = (why) => { log('stop ' + why); fs.rmSync(LOCK, { force: true }); fs.rmSync(STOP, { force: true }); process.exit(0); };
log(`start pid ${process.pid}`);
for (;;) {
  const t0 = Date.now();
  try {
    const [tu, vp] = await Promise.all([feed('TripUpdates'), feed('VehiclePositions')]);
    const { time, trips } = parseTrips(tu), tracked = parseTracked(vp), now = time || Math.floor(Date.now() / 1000);
    const { stops, ended } = tracker.update(trips, tracked, now);
    save('stops', stops); save('trips', ended);
    save('polls', [{ time: Math.floor(Date.now() / 1000), feed: now, trips: trips.length, tracked: tracked.size, kb: Math.round((tu.length + vp.length) / 1024) }]);
  } catch (e) { log('poll failed: ' + e.message); }
  if (Date.now() > UNTIL) leave('after 26 hours');
  for (let w = Date.now() - t0; w < EVERY; w += 1000) { if (fs.existsSync(STOP)) leave('asked'); await new Promise((r) => setTimeout(r, 1000)); }
}
