// Guard tests: what must stay true for the page to be safe to publish. Run with the others: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import live from '../api/live.js';

const ROOT = path.resolve(import.meta.dirname, '..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const heads = Object.fromEntries(JSON.parse(read('vercel.json')).headers[0].headers.map((h) => [h.key.toLowerCase(), h.value]));

test('production headers: scripts and styles only from this site, no framing', () => {
  const csp = heads['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
  assert.equal(heads['x-content-type-options'], 'nosniff');
  assert.ok(heads['referrer-policy'] && heads['permissions-policy'] && heads['strict-transport-security']);
});

test('the page builds text with textContent: no HTML strings, no eval, no inline script or style', () => {
  for (const f of ['public/app.js', 'public/plan.js']) assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|style="/, f);
  const html = read('public/index.html');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>|\son[a-z]+=|style="|<style/i);
  for (const m of html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)) assert.match(m[1], /^https:\/\/(translink\.com\.au|creativecommons\.org)\//, 'outside address in the page: ' + m[1]);
});

test('no key, token or .env in what is published', () => {
  for (const f of ['api/live.js', 'lib/summary.js', 'lib/track.js', 'lib/protobuf.js', 'lib/names.js', 'public/app.js', 'public/plan.js', 'public/index.html', 'vercel.json'])
    assert.doesNotMatch(read(f), /process\.env|api[_-]?key|secret|password|authorization|bearer/i, f);
  assert.match(read('.gitignore'), /\.env\*/); assert.match(read('.vercelignore'), /^\/data$/m);   // the collected raw data stays on the PC; '/data' and not 'data', which would also drop public/data
});

test('the scheduled job: no stored key, nothing started by outsiders, each job with the rights it needs', () => {
  const dir = '.github/workflows', all = fs.readdirSync(path.join(ROOT, dir)).map((f) => [f, read(`${dir}/${f}`)]);
  for (const [f, y] of all) {
    assert.doesNotMatch(y, /secrets\.|pull_request|issue_comment|repository_dispatch|write-all/, f);
    for (const m of y.matchAll(/uses: (\S+)/g)) assert.match(m[1], /^actions\/[\w-]+@[0-9a-f]{40}$/, f);   // GitHub's own actions, pinned
  }
  const y = Object.fromEntries(all)['collect.yml'].replace(/\r/g, ''), job = (n) => new RegExp(`\\n  ${n}:\\n([\\s\\S]*?)(?=\\n  [\\w-]+:\\n|$)`).exec(y)[1];
  assert.match(y, /\npermissions: \{\}/);
  for (const n of ['read', 'publish', 'keep-day']) assert.doesNotMatch(job(n), /actions: write/, n);
  assert.doesNotMatch(job('keep-day'), /push[^\n]* (-f|--force|\+)/);   // the kept days are only added to
  assert.equal([...y.matchAll(/push -q -f origin (\S+)/g)].map((m) => m[1]).join(), 'next:data');
  assert.match(job('next'), /name: every-5-minutes/);            // the timer
  assert.doesNotMatch(job('next'), /needs:|contents: write/);    // a reading that fails must not end the chain
  assert.match(y, /group: read-the-feed\n  cancel-in-progress: false/);   // never two chains
});

test('the server function answers GET only and asks only Translink, and our own published names', async () => {
  const res = { head: {}, setHeader(k, v) { this.head[k] = v; }, end(b) { this.body = b; } };
  await live({ method: 'POST' }, res);
  assert.equal(res.statusCode, 405);
  const src = read('api/live.js'), names = read('lib/names.js');
  assert.deepEqual([...src.matchAll(/https?:\/\/[^'"`\s]+/g)].map((m) => m[0]), ['https://gtfsrt.api.translink.com.au/api/realtime/SEQ/']);
  assert.deepEqual([...names.matchAll(/https?:\/\/[^'"`\s]+/g)].map((m) => m[0]), ['https://phuc2405.github.io/seq-transit-delays/data/names.json']);
  assert.doesNotMatch(src + names, /req\.(query|body|url|headers)/);   // nothing a visitor sends can change what is fetched
});
