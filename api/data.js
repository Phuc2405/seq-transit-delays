// The page's saved numbers. A scheduled job works them out about every 5 minutes and publishes them as plain files;
// this function passes them on, so the page keeps talking to its own address only. One answer is shared for a minute.
const FROM = 'https://phuc2405.github.io/seq-transit-delays/data/';
const OK = /^(?:report|routes|stops)\.json$|^scope\/[a-z-]{1,40}\.json$|^route\/\d{1,5}\.json$/;

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') { res.statusCode = 405; return res.end('{"error":"GET only"}'); }
  const f = String(new URL(req.url, 'http://x').searchParams.get('f') || '');
  if (!OK.test(f)) { res.statusCode = 404; res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600'); return res.end('{"error":"no such file"}'); }
  try {
    const r = await fetch(FROM + f, { signal: AbortSignal.timeout(8000) });
    if (r.status === 404) { res.statusCode = 404; res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60'); return res.end('{"error":"no such file"}'); }
    if (!r.ok) throw new Error(`${f} ${r.status}`);
    const body = Buffer.from(await r.arrayBuffer());
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
    res.end(body);
  } catch (e) {
    console.error(e.message);
    res.statusCode = 502; res.setHeader('Cache-Control', 'no-store');
    res.end('{"error":"the saved numbers did not answer"}');
  }
}
