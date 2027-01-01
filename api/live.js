// The one server function: reads the Translink feeds (free, no key) and answers with a small summary.
// Everybody who opens the page inside the same 20 seconds shares one answer, so Translink is asked once, not once per visitor.
import { summarise } from '../lib/summary.js';
import { reader } from '../lib/names.js';

const BASE = 'https://gtfsrt.api.translink.com.au/api/realtime/SEQ/';
const KEEP = 20_000;
const names = reader();
let saved = null, pending = null;

async function feed(name) {
  const r = await fetch(BASE + name, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`feed ${name} ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function load() {
  const [vehicles, trips, alerts, { routes, stops }] = await Promise.all([feed('VehiclePositions'), feed('TripUpdates'), feed('alerts'), names()]);
  saved = { at: Date.now(), body: JSON.stringify(summarise({ vehicles, trips, alerts }, routes, stops)) };
  return saved;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') { res.statusCode = 405; return res.end('{"error":"GET only"}'); }
  try {
    if (!saved || Date.now() - saved.at > KEEP) await (pending ||= load().finally(() => { pending = null; }));
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20, stale-while-revalidate=40');
    res.end(saved.body);
  } catch (e) {
    console.error(e.message);
    res.statusCode = 502; res.setHeader('Cache-Control', 'no-store');
    res.end('{"error":"Translink did not answer"}');
  }
}
