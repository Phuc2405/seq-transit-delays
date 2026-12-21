// Follows every bus trip from poll to poll and says when a stop is finished. No network or files here, so it can be tested.
//
// How the feed works: a stop stays in a trip's list until the bus has passed it, and its time is corrected on the way.
// So the last value seen just before a stop disappears is very close to what really happened.
import { read, sub, text, num } from './protobuf.js';

export const AHEAD = 600;   // also keep what the feed promised about 10 minutes before the bus came, to score the promise later
const PASSED = 90;          // a stop only counts as passed when its time was at most this many seconds away at the last look
const LONGEST = 900;        // a reader that comes back after more than 15 minutes cannot say what happened in between

/** TripUpdates feed -> plain trips. */
export function parseTrips(buf) {
  const feed = read(buf), trips = [];
  for (const e of feed[2] || []) {
    const u = sub(read(e), 3), t = sub(u, 1);
    const stops = [];
    for (const raw of u[2] || []) {
      const s = read(raw), arr = sub(s, 2), dep = sub(s, 3);
      const time = num(arr, 2) ?? num(dep, 2);
      if (time == null) continue;
      stops.push({ seq: num(s, 1) ?? 0, stop: text(s, 4), skipped: num(s, 5) === 1, time, arr: num(arr, 1) ?? null, dep: num(dep, 1) ?? null });
    }
    trips.push({ id: text(t, 1), date: text(t, 3), start: text(t, 2), route: text(t, 5), state: num(t, 4) ?? 0, vehicle: text(sub(u, 3), 1), stops });
  }
  return { time: num(sub(feed, 1), 3), trips };
}

/** Trip ids that have a vehicle sending its position. */
export function parseTracked(buf) {
  const ids = new Set();
  for (const e of read(buf)[2] || []) { const id = text(sub(sub(read(e), 4), 1), 1); if (id) ids.add(id); }
  return ids;
}

export class Tracker {
  constructor() { this.trips = new Map(); }

  /** What has to be kept between 2 looks when the reader does not stay running (a job that starts every 5 minutes). */
  toJSON() { return { trips: [...this.trips].map(([k, t]) => [k, { ...t, pending: [...t.pending] }]) }; }
  static from(saved) { const t = new Tracker(); for (const [k, v] of saved?.trips || []) t.trips.set(k, { ...v, pending: new Map(v.pending) }); return t; }

  /**
   * One poll. Returns the stops passed since the last poll and the trips that left the feed.
   * `gap` is the time since the last poll in seconds. A stop that is gone at this look counts as passed when its last
   * time was no later than about now: with a look every 30 seconds that is a measured arrival, with a look every
   * 5 minutes it is the feed's last forecast, made up to 5 minutes before. `lead` on each row says which.
   */
  update(trips, tracked, now, gap = 30) {
    const stops = [], ended = [], here = new Set();
    this.limit = Math.max(PASSED, Math.min(gap, LONGEST) + 60); const wide = Math.max(120, Math.min(gap, AHEAD));
    for (const t of trips) {
      const key = t.date + '|' + t.id; here.add(key);
      const old = this.trips.get(key) || { date: t.date, id: t.id, route: t.route, start: t.start, first: now, polls: 0, live: 0, passed: 0, state: 0, pending: new Map() };
      const live = tracked.has(t.id);
      old.polls++; if (live) old.live++; old.state = t.state; old.last = now; if (t.vehicle) old.vehicle = t.vehicle;
      const seqs = new Set(t.stops.map((s) => s.seq));
      for (const [seq, s] of old.pending) if (!seqs.has(seq)) { old.pending.delete(seq); this.#close(old, s, stops); }
      for (const s of t.stops) {
        const p = old.pending.get(s.seq);
        const early = p?.early ?? (live && s.time - now <= AHEAD && s.time - now > AHEAD - wide ? s.arr ?? s.dep : null);
        old.pending.set(s.seq, { ...s, early, seen: now, live });
      }
      this.trips.set(key, old);
    }
    for (const [key, t] of this.trips) {
      if (here.has(key)) continue;
      for (const s of t.pending.values()) this.#close(t, s, stops);
      this.trips.delete(key);
      ended.push({ date: t.date, trip: t.id, route: t.route, start: t.start, vehicle: t.vehicle || '', state: t.state, first: t.first, last: t.last, polls: t.polls, live: t.live, passed: t.passed });
    }
    return { stops, ended };
  }

  #close(t, s, out) {
    const lead = s.time - s.seen;
    if (lead > (this.limit ?? PASSED)) return;               // it left the feed before the bus got there: not an observation
    t.passed++;
    out.push({ date: t.date, trip: t.id, route: t.route, seq: s.seq, stop: s.stop, planned: s.time - (s.arr ?? s.dep ?? 0), arr: s.arr, dep: s.dep, early: s.early, lead, live: s.live ? 1 : 0, skipped: s.skipped ? 1 : 0 });
  }
}
