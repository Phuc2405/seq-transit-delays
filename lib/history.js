// One finished day in a few KB, kept for good (the raw rows are deleted after 21 days). No files or network here, so it can be tested.
//
// What is kept is counts, not middle values: the middle values of 7 days cannot be put together into the middle value of a week, counts can.
// For every route and hour of the day: how many trips ended how many minutes late, at the last stop where the vehicle was seen.
import * as A from './analyse.js';

// Whole minutes, away from zero: 1 = up to 1 minute late, 6 = over 5 and up to 6 minutes late, -2 = over 1 and up to 2 minutes early.
// The page's own limits (late: more than 5 minutes, early: more than 1) then fall exactly between 2 of these numbers.
export const minute = (sec) => (sec > 0 ? Math.ceil(sec / 60) : -Math.ceil(-sec / 60) || 0);
const LATE = minute(A.LATE + 1), EARLY = minute(A.EARLY - 1), MODES = ['bus', 'train', 'ferry', 'tram'], WHOLE = 972;   // a whole day: read in 90% of the 1080 minutes from 5:00 to 23:00

/** Minutes between 5:00 and 23:00 (1080 of them) in which the feed was watched: time between 2 readings at most 15 minutes apart. */
export function watched(date, times) {
  const from = Date.parse(date + 'T05:00:00+10:00') / 1000, to = from + 18 * 3600, t = [...times].sort((a, b) => a - b); let s = 0;
  for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] <= 900) s += Math.max(0, Math.min(t[i], to) - Math.max(t[i - 1], from));
  return Math.round(s / 60);
}

/** Hours in which the feed was watched, however often it is read: time between 2 readings at most 15 minutes apart. */
export const hoursRead = (times) => { const t = [...times].sort((a, b) => a - b); let s = 0; for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] <= 900) s += t[i] - t[i - 1]; return s / 3600; };

/** Which of the saved days the page is worked out from. polls = Map: day -> times of its readings, in order of date.
 *  Until one day was read from morning to night (90% of 5:00 to 23:00), every day there is. After that only such days, and the one still going on.
 *  Weekdays only, as soon as there is one. full = how many of the days are whole, today = the last one is still going on. */
export function daysToUse(polls) {
  const all = [...polls.keys()], full = all.filter((d) => watched(d, polls.get(d)) >= WHOLE), last = all.at(-1), use = full.length ? all.filter((d) => full.includes(d) || d === last) : all;
  const week = use.filter((d) => ![0, 6].includes(new Date(d + 'T00:00Z').getUTCDay())), days = week.length ? week : use, whole = days.filter((d) => full.includes(d));
  return { days, whole, today: whole.length > 0 && days.includes(last) && !full.includes(last), kind: whole.length ? (week.length ? 'weekday' : 'weekend day') : '' };
}

/** date '2026-12-21'; rows, ended, polls = the saved rows of that day and of the next one (a trip that runs past midnight is saved under the next day).
 *  info = each trip's direction, stops and routes = names, as in the analysis. */
export function dayOf({ date, rows, ended, polls, info, stops, routes, roads = 100 }) {
  const ymd = date.replaceAll('-', ''), mine = rows.filter((r) => r.date === ymd), trips = A.tripsOf(mine), gone = ended.filter((t) => t.date === ymd && A.watchedWhole(t));
  const modeOf = (r) => routes[r]?.[2] || 'bus', short = (r) => routes[r]?.[0] || r;
  const times = polls.map((p) => p.time).filter((t) => new Date(t * 1000 + 36e6).toISOString().slice(0, 10) === date).sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b), leads = mine.map((r) => r.lead).filter((x) => x != null);
  const out = { v: 1, date, read: { looks: times.length, gap: gaps.length ? gaps[gaps.length >> 1] : null, watched: watched(date, times), forecast: leads.length ? Math.round(100 * leads.filter((x) => x > 60).length / leads.length) : 0 }, kinds: {}, routes: {}, roads: [] };
  for (const m of MODES) {
    const ts = trips.filter((t) => modeOf(t.route) === m), whole = gone.filter((t) => modeOf(t.route) === m); if (!ts.length && !whole.length) continue;
    const area = m === 'bus' ? A.routeAreas(ts, stops, (t) => short(t.route)) : null;
    out.kinds[m] = { trips: ts.length, pairs: A.bunches(ts, info).pairs, promise: A.promise(ts), silent: { trips: whole.length, none: whole.filter((t) => !t.live).length } };
    for (const t of ts) {
      if (t.stops.length < 4) continue;   // the same rule as the ranking of routes
      const e = t.stops.at(-1), h = Math.floor(((e.planned + 36000) % 86400) / 3600), k = m + '|' + short(t.route), n = minute(e.arr);
      const r = out.routes[k] ??= { ...(area ? { area: area.get(short(t.route)) || 'brisbane' } : {}), hours: {} }, c = r.hours[h] ??= {}; c[n] = (c[n] || 0) + 1;
    }
    for (const s of A.sectionsOf(A.linksOf(ts, m !== 'bus'), stops, Infinity)) { const r = A.sectionReport(s, stops, routes); if (r.held) out.roads.push({ kind: m, name: r.name, a: r.a, b: r.b, seen: r.buses, held: r.held, typical: r.typical, bad: r.bad }); }
  }
  out.roads = out.roads.sort((a, b) => b.held - a.held || b.typical - a.typical).slice(0, roads);
  return out;
}

/** Any days put together, for the routes that are wanted: trips, share that ended late and early (exact), and how late the middle trip ended (to half a minute). */
export function sumUp(days, want = () => true) {
  const n = new Map(); let trips = 0, late = 0, early = 0;
  for (const d of days) for (const [k, r] of Object.entries(d.routes)) if (want(k, r)) for (const c of Object.values(r.hours)) for (const [m, x] of Object.entries(c)) { n.set(+m, (n.get(+m) || 0) + x); trips += x; if (+m >= LATE) late += x; if (+m <= EARLY) early += x; }
  let left = trips / 2, middle = null; for (const m of [...n.keys()].sort((a, b) => a - b)) { left -= n.get(m); if (left <= 0) { middle = m - Math.sign(m) / 2; break; } }
  return { trips, late: trips ? Math.round(100 * late / trips) : 0, early: trips ? Math.round(100 * early / trips) : 0, middle };
}

/** The last 7 finished days against the 7 days before them, always the same weekdays on both sides: a day counts only when it and the same weekday
 *  a week earlier were both read for at least 90% of 5:00 to 23:00. null until 5 of the 7 weekdays can be compared, or when a side has under 100 trips.
 *  pairs run from the oldest day to the latest; a weekday that cannot be compared is left out of the sums and has now = before = null. */
export function twoWeeks(days, want, { least = 5, trips = 100 } = {}) {
  const by = new Map(days.map((d) => [d.date, d])), last = [...by.keys()].sort().at(-1); if (!last) return null;
  const shift = (d, n) => new Date(Date.parse(d + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10), whole = (d) => by.has(d) && by.get(d).read.watched >= WHOLE;
  const pairs = Array.from({ length: 7 }, (_, i) => { const date = shift(last, i - 6), was = shift(date, -7), ok = whole(date) && whole(was); return { date, was, now: ok ? sumUp([by.get(date)], want) : null, before: ok ? sumUp([by.get(was)], want) : null }; });
  const good = pairs.filter((p) => p.now), now = sumUp(good.map((p) => by.get(p.date)), want), before = sumUp(good.map((p) => by.get(p.was)), want);
  return good.length < least || now.trips < trips || before.trips < trips ? null : { now, before, pairs };
}

/** The saved timetable files (schedule-DATE.trips.json, .shapes.json) that no kept reading needs any more: a newer timetable
*  was already in use before the day `oldest`, the first day that is still kept. The newest timetable always stays. */
export function outdated(files, oldest) {
  const date = (f) => /^schedule-(\d{4}-\d\d-\d\d)\.(?:trips|shapes)\.json$/.exec(f)?.[1], dates = [...new Set(files.map(date).filter(Boolean))].sort();
  return files.filter((f) => { const d = date(f), next = d && dates[dates.indexOf(d) + 1]; return next && next < oldest; });
}
