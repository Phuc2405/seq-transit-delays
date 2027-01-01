// A route or stop that leaves the timetable keeps its name while its trips are still counted (scripts/build_schedule.py).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { outdated } from '../lib/history.js'; import { checked, reader } from '../lib/names.js'; import routes from '../lib/routes.js';
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), SCRIPT = new URL('../scripts/build_schedule.py', import.meta.url);
const ago = (n) => new Date(Date.now() + 36e6 - n * 864e5).toISOString().slice(0, 10);   // Brisbane
const ZIP = 'import json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1],"w")\nfor k,v in json.loads(sys.argv[2]).items(): z.writestr(k,v)\nz.close()';

function build(routes, stops, lib, gone) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-')), at = (...p) => path.join(dir, ...p), js = (o) => '// note\nexport default ' + JSON.stringify(o) + ';\n';
  try {
    for (const d of ['scripts', 'lib', 'data']) fs.mkdirSync(at(d));
    fs.copyFileSync(SCRIPT, at('scripts/b.py'));
    if (lib) { fs.writeFileSync(at('lib/routes.js'), js(lib.routes)); fs.writeFileSync(at('lib/stops.js'), js(lib.stops)); }
    if (gone) fs.writeFileSync(at('data/gone-names.json'), JSON.stringify(gone));
    execFileSync(PY, ['-c', ZIP, at('data/s.zip'), JSON.stringify({
      'routes.txt': 'route_id,route_short_name,route_long_name,route_type\n' + routes.join('\n'), 'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\n' + stops.join('\n'),
      'trips.txt': 'trip_id,direction_id,trip_headsign,shape_id\n', 'shapes.txt': 'shape_id,shape_pt_sequence,shape_pt_lat,shape_pt_lon\n' })]);
    execFileSync(PY, [at('scripts/b.py'), at('data/s.zip')]);
    const read = (f) => { const t = fs.readFileSync(at('lib', f), 'utf8'); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); };
    return { routes: read('routes.js'), stops: read('stops.js'), gone: JSON.parse(fs.readFileSync(at('data/gone-names.json'), 'utf8')) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const OLD = { routes: { 'CLCL-5': ['CLCL', 'Cleveland', 'train'], '134-4': ['134', 'Old name', 'bus'] }, stops: { 1: ['Gone station', -27.5, 153], 2: ['Old place', -27.5, 153] } };

test('a name that left the timetable stays, and a changed name or place is the new one', () => {
  const r = build(['134-4,134,New name,3'], ['2,Moved place,-27.6,153.1'], OLD);
  assert.deepEqual(r.routes, { '134-4': ['134', 'New name', 'bus'], 'CLCL-5': ['CLCL', 'Cleveland', 'train'] });
  assert.deepEqual(r.stops, { 1: ['Gone station', -27.5, 153], 2: ['Moved place', -27.6, 153.1] });
  assert.deepEqual(r.gone, { 'routes.js': { 'CLCL-5': ago(0) }, 'stops.js': { 1: ago(0) } });
});
test('it is dropped once the readings of that time are gone, and the first day it was missing is not forgotten', () => {
  const at = (n) => build(['134-4,134,New name,3'], ['2,Moved place,-27.6,153.1'], OLD, { 'routes.js': { 'CLCL-5': ago(n) }, 'stops.js': {} });
  assert.deepEqual(at(14).gone['routes.js'], { 'CLCL-5': ago(14) }); assert.ok(at(14).routes['CLCL-5']);
  assert.equal(at(28).routes['CLCL-5'], undefined); assert.deepEqual(at(28).gone['routes.js'], {});
});
test('a route that comes back is a normal route again; the very first timetable needs no older one', () => {
  const back = build(['CLCL-5,CLCL,Back again,2', '134-4,134,New name,3'], ['1,A,-27.5,153', '2,B,-27.5,153'], OLD, { 'routes.js': { 'CLCL-5': ago(20) }, 'stops.js': {} });
  assert.deepEqual(back.routes['CLCL-5'], ['CLCL', 'Back again', 'train']); assert.deepEqual(back.gone, { 'routes.js': {}, 'stops.js': {} });
  assert.deepEqual(build(['1-1,1,One,3'], ['9,Nine,-27,153']).routes, { '1-1': ['1', 'One', 'bus'] });
});

test('an older timetable stays as long as a kept day was read under it', () => {
  const f = (d) => [`schedule-${d}.shapes.json`, `schedule-${d}.trips.json`], all = [...f('2026-12-28'), ...f('2027-01-04'), ...f('2027-01-11'), 'stops-2026-12-28.csv.gz', 'gone-names.json'];
  assert.deepEqual(outdated(all, '2026-12-30'), []);
  assert.deepEqual(outdated(all, '2027-01-04'), []);                       // 4 January began under the older one
  assert.deepEqual(outdated(all, '2027-01-05'), f('2026-12-28'));
  assert.deepEqual(outdated(f('2026-12-28'), '2027-06-01'), []);           // the newest one never goes
});
test('the names for the vehicles on the road now: published ones win, the spare ones stay when those cannot be read', async () => {
  const ok = { routes: { '999-4': ['999', 'New route', 'bus'], bad: ['x'], odd: ['a', 'b', 'boat'] }, stops: { 77777: 'New stop', 5: 3 } }, id = Object.keys(routes)[0];
  const x = checked(ok); assert.deepEqual(x.routes['999-4'], ['999', 'New route', 'bus']); assert.deepEqual(x.stops[77777], ['New stop']);
  assert.equal(x.routes.bad, undefined); assert.equal(x.routes.odd, undefined); assert.equal(typeof x.stops[5][0], 'string'); assert.deepEqual(x.routes[id], routes[id]);
  for (const wrong of [null, [], {}, { routes: {}, stops: {} }, 'text']) assert.equal(checked(wrong), null);
  let now = 0, asked = 0, answer = () => { throw new Error('down'); }; const say = console.error; console.error = () => {};
  const names = reader(async () => { asked++; return answer(); }, () => now);
  try {
    assert.deepEqual((await names()).routes[id], routes[id]); await names(); assert.equal(asked, 1);          // not again at once
    now += 11 * 6e4; answer = () => ({ ok: true, json: async () => ok }); assert.ok((await names()).routes['999-4']); assert.equal(asked, 2);
    now += 5 * 36e5; await names(); assert.equal(asked, 2);
    now += 2 * 36e5; answer = () => ({ ok: false, status: 404 }); assert.ok((await names()).routes['999-4']); assert.equal(asked, 3);   // the last good names stay
  } finally { console.error = say; }
});
