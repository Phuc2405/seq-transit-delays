// A route or stop that leaves the timetable keeps its name while its trips are still counted (scripts/build_schedule.py).
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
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
