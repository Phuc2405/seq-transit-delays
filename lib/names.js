// The route and stop names for the vehicles on the road now. They come from the numbers the scheduled job publishes, which follow
// Translink's timetable by themselves; the names that went up with the page are the spare ones, for when those cannot be read.
import routes from './routes.js';
import stops from './stops.js';

export const FROM = 'https://phuc2405.github.io/seq-transit-delays/data/names.json';
const KEEP = 6 * 36e5, AGAIN = 10 * 6e4, MODES = new Set(['bus', 'train', 'ferry', 'tram']);

/** What was published -> names in the form summarise() reads, or null when it is not what it should be. */
export function checked(x) {
  const r = Object.entries(x?.routes || {}).filter(([, v]) => Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && MODES.has(v[2]));
  const s = Object.entries(x?.stops || {}).filter(([, v]) => typeof v === 'string');
  return r.length && s.length ? { routes: { ...routes, ...Object.fromEntries(r) }, stops: { ...stops, ...Object.fromEntries(s.map(([id, n]) => [id, [n]])) } } : null;
}

/** names() answers with the latest names it has; it looks for newer ones every 6 hours, and 10 minutes after a look that failed. */
export function reader(get = () => fetch(FROM, { signal: AbortSignal.timeout(4000) }), clock = Date.now) {
  let have = { routes, stops }, next = 0;
  return async () => {
    if (clock() < next) return have;
    next = clock() + AGAIN;
    try {
      const r = await get(); if (!r.ok) throw new Error('names ' + r.status);
      const x = checked(await r.json()); if (!x) throw new Error('names: not the expected form');
      have = x; next = clock() + KEEP;
    } catch (e) { console.error(e.message); }
    return have;
  };
}
