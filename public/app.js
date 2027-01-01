import { candidates, changes, plans, every, forecast, slot, walkMin, metres, RINGS, typical, catchAt, timetable, nextPlanned, arrivals, arriveBy } from './plan.js';

const $ = (id) => document.getElementById(id), fmt = (n) => Number(n).toLocaleString('en-AU');

// Words for the kind of vehicle on show. The page is written for buses. For a train, ferry or tram these whole words are swapped
// in every text the page puts on screen: bus(es), road(s), stop(s). Names from the data are safe: station and terminal names do not hold these words in lower case.
const VOC = {
  bus: { one: 'bus', many: 'buses', way: 'road', ways: 'roads', stop: 'stop', stops: 'stops', label: 'Bus' },
  train: { one: 'train', many: 'trains', way: 'track', ways: 'tracks', stop: 'station', stops: 'stations', label: 'Train' },
  ferry: { one: 'ferry', many: 'ferries', way: 'water', ways: 'crossings', stop: 'terminal', stops: 'terminals', label: 'Ferry' },
  tram: { one: 'tram', many: 'trams', way: 'track', ways: 'tracks', stop: 'station', stops: 'stations', label: 'Tram' }
};
let V = VOC.bus, SWAP = null;
const up = (s) => s[0].toUpperCase() + s.slice(1);
// lit('bus') keeps a word as written (a bus leg inside the train view): an invisible mark in front, taken out again when the text is put on screen
const lit = (s) => '\u2060' + s;
// the words inside the name of a stop are left alone: "Elizabeth Street Stop 82", "Capalaba bus station, stop A", "Carina Bus Depot"
const WORD = /\u2060?\b(?:(?<!\bL\d )[Bb]us(?:es)?(?! (?:[Ss]tation|[Dd]epot|[Ii]nterchange))|roads?|(?<!routing |District |\bL\d bus |[Aa]rrivals? |[Tt]emp(?:orary)? )[Ss]tops?(?! ?\d| [A-Z]\b))\b/g;
const words = (s) => (typeof s !== 'string' ? s : (SWAP ? s.replace(WORD, (m) => (m[0] === '\u2060' ? m : SWAP[m])) : s).replaceAll('\u2060', ''));
function speak(mode) {
  V = VOC[mode] || VOC.bus;
  SWAP = V === VOC.bus ? null : { bus: V.one, buses: V.many, Bus: up(V.one), Buses: up(V.many), road: V.way, roads: V.ways, stop: V.stop, stops: V.stops, Stop: up(V.stop), Stops: up(V.stops) };
}
// "Your trip" does not follow the kind of vehicle on show: each text there is said in the kind of the route it is about, or in no kind at all (as('bus') with words that fit every kind)
function as(mode, fn) { const v = V, s = SWAP; speak(mode); try { return fn(); } finally { V = v; SWAP = s; } }
const kindOf = (n) => (IX && IX[n] && IX[n].mode) || 'bus';
// fixed text of index.html marked data-say: said in one kind of vehicle, as often as needed (the text as written is kept)
const RAW = new WeakMap();
function tell(part, mode) {
  as(mode, () => { for (const e of part.querySelectorAll('[data-say]')) {
    for (const n of e.childNodes) if (n.nodeType === 3) { if (!RAW.has(n)) RAW.set(n, n.nodeValue); n.nodeValue = words(RAW.get(n)); }
    if (e.hasAttribute('aria-label')) { if (!RAW.has(e)) RAW.set(e, e.getAttribute('aria-label')); e.setAttribute('aria-label', words(RAW.get(e))); }
  } });
}
const SAY = new Set(['textContent', 'title', 'placeholder', 'aria-label', 'label']);
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, raw] of Object.entries(props)) { const v = SAY.has(k) ? words(raw) : raw; if (k in e) e[k] = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v); }
  e.append(...kids.filter((x) => x != null).map(words));
  return e;
}
const BNE = { timeZone: 'Australia/Brisbane' };
const clock = (t) => new Date(t * 1000).toLocaleString('en-AU', { ...BNE, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const hm = (t) => new Date(t * 1000).toLocaleString('en-AU', { ...BNE, hour: 'numeric', minute: '2-digit' });
const hd = (s) => { const n = Date.now() / 1000; return hm(n - ((n + 36000) % 86400) + s); };   // a time of the Brisbane day, given in seconds since midnight
const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
// what was read in the last 5 minutes is kept (the numbers change about every 5 minutes), so a view seen before opens at once
const kept = new Map();
function read(u) {
  const k = kept.get(u); if (k && Date.now() - k.at < 300000) return k.p;
  const p = get(u); kept.set(u, { at: Date.now(), p }); p.catch(() => kept.delete(u)); return p;
}
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const INK = '#191919', GREY = '#7d8791';
// the street map is greyed and faded in style.css, so the coloured lines are the only loud thing on it
const base = (m) => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
const pin = (html, cls = '', size = 22, lift = 0) => L.divIcon({ className: 'pin ' + cls, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2 + lift] });

let D, map, picked = null, share = 1, showAll = false, busLayer, busTimer;

// ---- tabs
// 3 tabs on top. "Routes and roads" and "Your trip" each hold 2 views; a view is opened by its own button (t-rt, t-fix, t-go, t-life)
const tops = [...document.querySelectorAll('nav [role=tab]')], subs = [...document.querySelectorAll('.views [role=tab]')], leaves = [$('t-ov'), ...subs], last = {};
let group = 'ov';
const panel = (x) => $(x.getAttribute('aria-controls')), firstOf = (g) => last[g] || leaves.find((x) => x.dataset.g === g);
function howFor() { for (const n of $('howout').querySelectorAll('[data-g]')) n.hidden = !(n.dataset.g === group || n.dataset.g === 'all'); }   // the fold explains the open tab only
function open(t, focus) {
  group = t.dataset.g; last[group] = t;
  $('scope').hidden = group === 'trip';   // "Your trip" uses every kind of vehicle and every area
  for (const x of tops) { const on = x.dataset.g === group; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; panel(x).hidden = !on; }
  for (const x of subs) if (x.dataset.g === group) { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; panel(x).hidden = !on; }
  howFor();
  if (focus) focus.focus();
  history.replaceState(null, '', '#/' + t.getAttribute('aria-controls'));   // not '#fix': that would make the browser scroll down to the panel
  if (t.id === 't-fix') { map?.invalidateSize(); fix(); }   // the map is built the first time its tab is shown
  if (t.id === 't-go') { go(); goMap?.invalidateSize(); }
  if (t.id === 't-life') { life(); tripMap?.invalidateSize(); }
  if (t.id === 't-catch') { catchView(); catchMap?.invalidateSize(); }
}
const ARROW = { ArrowRight: 1, ArrowLeft: -1 };
tops.forEach((t, i) => {
  t.onclick = () => open(firstOf(t.dataset.g));   // a tab comes back on the view last used in it
  t.onkeydown = (e) => { const d = ARROW[e.key]; if (d) { const n = tops[(i + d + tops.length) % tops.length]; open(firstOf(n.dataset.g), n); } };
});
subs.forEach((t) => {
  t.onclick = () => open(t);
  t.onkeydown = (e) => { const d = ARROW[e.key]; if (!d) return; const mine = subs.filter((x) => x.dataset.g === t.dataset.g), n = mine[(mine.indexOf(t) + d + mine.length) % mine.length]; open(n, n); };
});

// ---- overview: the whole network on one screen. Shares, rates and middle values only; each block leads to the tab that explains it.
const THIN = 100;   // a view (a kind of vehicle, an area) gets its overview from 100 trips
const HOUR = (h) => (h === 0 ? '12 am' : h < 12 ? h + ' am' : h === 12 ? '12 pm' : h - 12 + ' pm'), FEW = 20;   // an hour is judged from 20 trips
function overview() {
  const out = $('ovout'), N = D.net, solid = (D.rank || []).filter((r) => r.trips >= SOLID);
  if (!N || N.trips < THIN) return out.replaceChildren(el('p', { class: 'empty', textContent: `Only ${fmt(N ? N.trips : 0)} ${V.one} ${N && N.trips === 1 ? 'trip' : 'trips'} seen so far${D.hours ? `, in ${D.hours} ${D.hours === 1 ? 'hour' : 'hours'}` : ''}. The figures appear from ${THIN} trips, so that a share means something.` }));
  const on = Math.max(0, 100 - N.late - N.early), Q = D.promise, s = D.silent, b = D.bunch, d = denom();
  const seg = (p, c) => { if (!p) return null; const i = el('i', { class: c }); i.style.flex = `${p} 0 0`; return i; };
  const bar3 = (late, ok, early) => el('div', { class: 'meter3', title: `${late}% late, ${ok}% on time, ${early}% early` }, seg(late, 'late'), seg(ok, 'ok'), seg(early, 'early'));
  const tile = (label, value, note, extra) => el('div', { class: 'tile' }, el('span', { textContent: label }), el('b', { textContent: value }), extra, el('small', { textContent: note }));
  const link = (text, go) => el('button', { class: 'link', type: 'button', textContent: text, onclick: go });
  // 1. four figures
  const tiles = el('div', { class: 'tiles' },
    tile('Trips that ended late', N.late + '%', `${on}% ended on time and ${N.early}% early, of ${fmt(N.trips)} trips. Late: more than 5 min behind at the last stop where the bus was seen.`, bar3(N.late, on, N.early)),
    tile(`Translink's arrival times, ${D.gap >= 120 ? '5 to 10' : '10'} min ahead`, Q && Q.n >= 500 ? Q.within2 + '%' : 'not yet', Q && Q.n >= 500 ? `were right within 2 minutes. ${Q.later}% of buses came later than promised, ${Q.sooner}% sooner.` : 'Not enough data yet.'),
    tile('Buses of one route that came in a pair', b && b.pairs ? `${nice(b.pairs / d)} ${when()}` : 'none', b && b.pairs ? `Planned 5 min or more apart, they came less than 2 min apart.${b.routes[0][2] > 1 ? ` Most often route ${b.routes[0][0]}.` : ''}` : 'None seen yet.'),
    tile('Trips that never sent a position', s && s.trips >= 100 ? nice((100 * s.none) / s.trips) + '%' : 'not yet', s && s.trips >= 100 ? `${fmt(s.none)} of ${fmt(s.trips)} trips. Some of those buses may have run with a broken sender, so this is not a count of missing buses.` : 'Not enough data yet.'));
  // 2. hour by hour
  const seen = N.hours.map(([p, n], hr) => ({ p, n, hr })).filter((x) => x.n >= FEW), top = Math.max(...seen.map((x) => x.p), 10), worst = seen.slice().sort((x, y) => y.p - x.p)[0];
  const cols = N.hours.map(([p, n], hr) => {
    const ok = n >= FEW, bar = el('i', { class: ok ? '' : 'thin' }); bar.style.height = (ok ? Math.max(2, (100 * p) / top) : 0) + '%';
    const c = el('div', { class: 'hr' + (worst && worst.hr === hr ? ' top' : ''), tabindex: 0, title: ok ? `${HOUR(hr)} to ${HOUR((hr + 1) % 24)}: ${p}% of ${fmt(n)} trips ended late` : n ? `${HOUR(hr)}: only ${n} ${n === 1 ? 'trip' : 'trips'} seen, too few to judge` : `${HOUR(hr)}: no trip seen yet` },
      el('div', { class: 'col' }, ok ? el('em', { textContent: p + '%' }) : null, bar), el('span', { textContent: HOUR(hr) }));
    return c;
  });
  const table = el('details', { class: 'fold' }, el('summary', { textContent: 'Show the numbers' }), el('table', { class: 'hrt' }, el('thead', {}, el('tr', {}, el('th', { textContent: 'Hour' }), el('th', { textContent: 'Trips that ended late' }), el('th', { textContent: 'Trips seen' }))),
    el('tbody', {}, ...N.hours.map(([p, n], hr) => el('tr', {}, el('td', { textContent: `${HOUR(hr)} to ${HOUR((hr + 1) % 24)}` }), el('td', { textContent: n >= FEW ? p + '%' : n ? 'too few trips' : 'not seen yet' }), el('td', { textContent: fmt(n) }))))));
  const hours = el('div', { class: 'card' }, el('h2', { class: 'sub', textContent: 'When do trips end late?' }),
    el('p', { class: 'soft', textContent: worst ? `Share of trips that ended late, for each hour of the day. Worst so far: ${HOUR(worst.hr)} to ${HOUR((worst.hr + 1) % 24)}, ${worst.p}% of ${fmt(worst.n)} trips. An hour with fewer than ${FEW} trips is left empty.` : 'No hour has enough trips yet.' }),
    el('div', { class: 'hours', role: 'img', 'aria-label': 'Bar chart: share of trips that ended late, for each hour of the day. The numbers are in the table below.' }, ...cols), table);
  // 3. the last 7 days against the 7 before: only when there are enough days read from morning to night (twoWeeks in lib/history.js)
  const weeks = weekCard(D.weeks);
  // 4. where to look
  const rrow = (r) => el('li', {}, el('button', { type: 'button', title: `Look up route ${r.route}`, onclick: () => lookUp(r.route) }, el('b', { textContent: r.route }), el('span', { class: 'nm', textContent: r.long }), bar3(r.lateTrips, Math.max(0, 100 - r.lateTrips - (r.earlyTrips || 0)), r.earlyTrips || 0), el('span', { class: 'num', textContent: r.lateTrips + '% late' })));
  const best = solid.slice().sort((x, y) => x.lateTrips - y.lateTrips || y.trips - x.trips).slice(0, 5);
  const held = D.sections.map((x, i) => ({ x, i })).filter((o) => o.x.buses >= SOLID && o.x.held).sort((p, q) => q.x.held - p.x.held).slice(0, 5);
  const prow = ({ x, i }) => el('li', {}, el('button', { type: 'button', title: 'Show this piece of road on the map', onclick: () => openPiece(i) }, el('span', { class: 'nm wide2', textContent: x.name }), el('span', { class: 'num', textContent: `${nice(x.held / d)} ${when()}` })));
  const box = (title, note, rows, more) => el('div', { class: 'card' }, el('h2', { class: 'sub', textContent: title }), el('p', { class: 'soft', textContent: note }), rows.length ? el('ol', { class: 'toplist' }, ...rows) : el('p', { class: 'soft', textContent: 'Not enough data yet.' }), more);
  out.replaceChildren(tiles, weeks ? el('div', { class: 'ovpair' }, hours, weeks) : hours, el('div', { class: 'key' }, el('span', {}, el('i', { class: 'late' }), 'late: more than 5 min behind'), el('span', {}, el('i', { class: 'ok' }), 'on time'), el('span', {}, el('i', { class: 'early' }), 'early: more than 1 min ahead')), el('div', { class: 'ovcols' },
    box('Routes that end late most often', `Of the ${solid.length} routes seen on at least ${SOLID} trips.`, solid.slice(0, 5).map(rrow), link(`All ${solid.length} routes, and why`, () => open($('t-rt')))),
    box('Routes that keep to the timetable best', 'The smallest share of late trips.', best.map(rrow), link('Look up any route', () => { open($('t-rt')); $('rtfind')?.focus(); })),
    box('Pieces of road that hold up the most buses', 'Held up: the bus loses 1 minute or more there.', held.map(prow), link('See them on the map', () => { const built = mapOf === D; if (!built) routeSel = ''; open($('t-fix')); if (built) setMode(''); }))));
}
function weekCard(W) {
  if (!W) return null;
  const dayOf = (d, o) => new Date(d + 'T12:00:00+10:00').toLocaleDateString('en-AU', { ...BNE, ...o }), wd = (d) => dayOf(d, { weekday: 'short' }), dm = (d) => dayOf(d, { day: 'numeric', month: 'short' });
  const mid = (m) => { const k = Math.ceil(Math.abs(m)), w = m > 0 ? 'late' : 'early'; return !m ? 'on time' : k === 1 ? `less than 1 min ${w}` : `${k - 1} to ${k} min ${w}`; };
  const diff = W.now.late - W.before.late, ok = (p) => p.now && p.now.trips >= FEW && p.before.trips >= FEW, top = Math.max(10, ...W.pairs.filter(ok).flatMap((p) => [p.now.late, p.before.late]));
  const bar = (x, c) => { const i = el('i', { class: c }); i.style.height = Math.max(2, (100 * x.late) / top) + '%'; return i; };
  const why = (p) => (p.now ? 'too few trips to judge' : 'not read from morning to night in both weeks');
  const cols = W.pairs.map((p) => el('div', { class: 'wk', tabindex: 0, title: ok(p) ? `${wd(p.date)} ${dm(p.date)}: ${p.now.late}% of ${fmt(p.now.trips)} trips ended late. A week before, ${dm(p.was)}: ${p.before.late}% of ${fmt(p.before.trips)}` : `${wd(p.date)} ${dm(p.date)}: ${why(p)}` },
    el('div', { class: 'col' }, ok(p) ? el('em', { textContent: p.now.late + '%' }) : null, ok(p) ? el('div', { class: 'two' }, bar(p.before, 'was'), bar(p.now, 'now')) : el('small', { textContent: 'left out' })), el('span', { textContent: wd(p.date) })));
  const cell = (x, p) => el('td', { textContent: ok(p) ? `${x.late}% of ${fmt(x.trips)}` : 'left out' });
  const xmas = W.pairs.some((p) => ok(p) && [p.date, p.was].some((d) => d.slice(5) >= '12-24' || d.slice(5) <= '01-01'));
  return el('div', { class: 'card' }, el('h2', { class: 'sub', textContent: 'Better or worse than the week before?' }),
    el('p', { class: 'soft' }, el('b', { textContent: diff ? `${diff < 0 ? 'Better' : 'Worse'}: ${W.now.late}% of trips ended late` : `The same: ${W.now.late}% of trips ended late` }), diff ? ` in the last 7 days, ${W.before.late}% in the 7 days before.` : ' in the last 7 days and in the 7 days before.', xmas ? ' Christmas and New Year are in these days, so compare with care.' : ''),
    el('div', { class: 'weeks', role: 'img', 'aria-label': 'Bar chart: share of trips that ended late on each of the last 7 days, next to the same weekday a week before. The numbers are in the table below.' }, ...cols),
    el('div', { class: 'key' }, el('span', {}, el('i', { class: 'was' }), '7 days before'), el('span', {}, el('i', { class: 'now' }), 'last 7 days')),
    el('details', { class: 'fold' }, el('summary', { textContent: 'Show the numbers' }), el('table', { class: 'hrt' }, el('thead', {}, el('tr', {}, el('th', { textContent: 'Trips that ended late' }), el('th', { textContent: '7 days before' }), el('th', { textContent: 'Last 7 days' }))),
      el('tbody', {}, ...W.pairs.map((p) => el('tr', {}, el('td', { textContent: `${wd(p.date)} ${dm(p.was)} and ${dm(p.date)}` }), cell(p.before, p), cell(p.now, p))), el('tr', {}, el('td', { textContent: 'The middle trip ended' }), el('td', { textContent: mid(W.before.middle) }), el('td', { textContent: mid(W.now.middle) }))))));
}
function lookUp(r) { open($('t-rt')); const b = $('rtfind'); if (!b) return; b.value = r; b.dispatchEvent(new Event('input')); }
function openPiece(i) { const built = mapOf === D; if (!built) routeSel = ''; open($('t-fix')); if (!D.sections.length) return; if (built) setMode(''); if (S.has(i)) pick(i, true); }

// ---- 0. which route to improve: one line per route, the one that ends late most often first
const LOOKS = {
  steady: 'Late by about the same amount each time. The timetable looks too tight.',
  get swings() { return `Fine on some trips, late on others. ${D.mode === 'bus' ? 'That looks like traffic.' : 'The cause changes from trip to trip.'}`; },
  fine: 'The typical bus is close to the timetable. The late trips are the exceptions.',
  few: 'Too few buses on one stop pattern to say.'
};
const PARTS = ['the morning peak', 'the daytime', 'the afternoon peak', 'the evening and night'];
function routesTab() {
  const all = D.rank || [], solid = all.filter((r) => r.trips >= SOLID), out = $('rtout');   // same floor as the road pieces: 20 seen
  if (!solid.length) return out.replaceChildren(el('p', { class: 'empty', textContent: `Not enough trips seen yet. A route needs at least ${SOLID}.` }));
  const place = new Map(solid.map((r, k) => [r.route, k + 1])), piece = {};   // piece: for each route, the road piece where its own typical bus loses the most (at least 5 of its buses seen there)
  D.sections.forEach((s, i) => { for (const [r, n, sec] of s.routes) if (n >= 5 && sec >= 20 && (!piece[r] || sec > piece[r].sec)) piece[r] = { i, sec, name: s.name }; });
  let more = false, find = '';
  const head = (t, c) => el('th', { class: c || '', textContent: t });
  const sw = (c, t) => el('span', {}, el('i', { class: c }), t);
  // late first, so the red parts start at the same place and can be compared down the table
  const split = (r) => { const on = Math.max(0, 100 - r.lateTrips - (r.earlyTrips || 0)), seg = (p, c) => { if (!p) return null; const i = el('i', { class: c }); i.style.flex = `${p} 0 0`; return i; };
    return el('div', { class: 'latecell', title: `${r.lateTrips}% late, ${on}% on time, ${r.earlyTrips || 0}% early, of ${r.trips} trips` }, el('b', { textContent: r.lateTrips + '%' }), el('div', { class: 'meter3' }, seg(r.lateTrips, 'late'), seg(on, 'ok'), seg(r.earlyTrips || 0, 'early')), el('small', { textContent: `of ${r.trips} trips` })); };
  const looks = (r) => {
    if (r.trips < SOLID) return `Only ${r.trips} ${r.trips === 1 ? 'trip' : 'trips'} seen: too few to say.`;
    const w = (r.slots || []).map(([p, n], k) => ({ p, n, k })).filter((x) => x.n >= 5).sort((x, y) => y.p - x.p)[0];   // the time of day with the largest share of late trips, at least 5 trips
    const base = r.kind === 'fine' && r.lateTrips >= 15 ? `Its trips fall in 2 groups: ${100 - r.lateTrips}% end on time or early, ${r.lateTrips}% end late.` : LOOKS[r.kind || 'few'];
    return base + (w && w.p >= r.lateTrips + 15 ? ` Worst in ${PARTS[w.k]}: ${w.p}% of ${w.n} trips late.` : '');
  };
  const row = (r) => { const p = piece[r.route], k = place.get(r.route);
    return el('tr', {}, el('td', { class: 'n soft', textContent: k || '', title: k ? '' : `Not ranked: fewer than ${SOLID} trips seen` }), el('td', {}, el('b', { textContent: r.route }), el('small', { textContent: r.long })),
      el('td', {}, split(r)), el('td', { class: 'wide', textContent: looks(r) }),
      el('td', {}, el('div', { class: 'acts' }, p ? el('button', { class: 'go', type: 'button', textContent: 'Its roads on the map', title: `Its typical bus loses the most on ${p.name}: ${secs(p.sec)}`, onclick: () => openRoad(r.route, p.i) }) : null,
        r.n == null ? null : el('button', { class: 'go', type: 'button', textContent: 'Late or early at each stop', onclick: () => openTrip([r.n]) })))); };
  const box = el('input', { type: 'search', id: 'rtfind', placeholder: 'for example 130 or Chermside', autocomplete: 'off' }), body = el('div'), note = el('p', { class: 'soft shownote' });
  const draw = () => {
    const hit = find ? all.filter((r) => r.route.toLowerCase().startsWith(find) || (r.long || '').toLowerCase().includes(find)) : null, rows = hit ? hit.slice(0, 40) : more ? solid : solid.slice(0, 15);
    if (hit) note.replaceChildren(hit.length ? `${hit.length} ${hit.length === 1 ? 'route matches' : 'routes match'}${hit.length > 40 ? ', the first 40 are shown' : ''}. No number in front: fewer than ${SOLID} trips seen, not ranked yet.` : `No route matches "${box.value.trim()}". ${all.length} routes have been seen so far.`);
    else note.replaceChildren(...[more ? `All ${solid.length} routes seen on at least ${SOLID} trips, the one that ends late most often on top. ` : `The ${rows.length} routes that end late most often, of the ${solid.length} seen on at least ${SOLID} trips. `,
      solid.length > 15 ? el('button', { class: 'link', type: 'button', textContent: more ? 'Show the 15 worst only' : `Show all ${solid.length}`, onclick: () => { more = !more; draw(); } }) : null].filter(Boolean));
    body.replaceChildren(...[
      rows.length ? el('table', { class: 'rk' }, el('thead', {}, el('tr', {}, head(''), head('Route'), head('Trips that ended late'), head('What it looks like', 'wide'), head('Look closer'))), el('tbody', {}, ...rows.map(row))) : null,
      rows.length ? el('div', { class: 'key' }, sw('late', 'late: more than 5 min behind at the last stop where the bus was seen'), sw('ok', 'on time'), sw('early', 'early: more than 1 min ahead')) : null].filter(Boolean));
  };
  out.replaceChildren(el('div', { class: 'rtbar' }, el('label', { class: 'inline rtfind' }, 'Look up any route', box), note), body);
  box.oninput = () => { find = box.value.trim().toLowerCase(); draw(); };
  draw();
}
function openRoad(r, i) { const built = mapOf === D; if (!built) routeSel = r; open($('t-fix')); if (!D.sections.length) return; if (built) setMode(r); if (S.has(i)) pick(i, true); }   // the first time, fix() starts in this route's view

// ---- 1. where buses are delayed
// A road section is the road between 2 stops, with every route that passes it. There are 2 ways to look at it:
//   by road: the sections that hold up the most buses, all routes together. Held up = the bus loses 1 minute or more there. Shown as buses per hour.
//   by bus route: the sections of one route, scored by what the middle bus of that route loses there (the median).
// A rate and a middle value: neither grows as more data comes in.
const SHOWN = 40, SOLID = 20, OWN = 5;   // by road: the 40 worst sections that at least 20 buses were seen on. By route: sections with at least 5 of its buses
let routeSel = '', lastRoute = '', order = [], pos = [], step, tones; const S = new Map();
const denom = () => (D.dayCount && D.len) || D.dayCount || D.hours || 1, when = () => (D.dayCount ? `per ${D.kind}` : 'per hour');
const nice = (n) => (n >= 10 ? fmt(Math.round(n)) : String(Math.round(n * 10) / 10));
const secs = (n) => (n >= 60 ? `${Math.floor(n / 60)} min${n % 60 ? ` ${n % 60} sec` : ''}` : `${n} sec`);
const own = (s, r = routeSel) => s.routes.find((x) => x[0] === r);
const val = (s) => (routeSel ? own(s)[2] : s.held / denom()), shown = (s) => (routeSel ? secs(val(s)) : `${nice(val(s))} ${when()}`);
const LOST = ['#f5a068', '#ee6c26', '#c9500f', '#9c3c08', '#6e2904'];   // one hue, light to dark: more = darker
const TIME = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300], tick = (n) => (n < 60 ? `${n} sec` : `${Math.floor(n / 60)} min${n % 60 ? ' ' + (n % 60) : ''}`);
function scale() {
  let all = D.sections.map((_, i) => i);
  if (routeSel) { all = all.filter((i) => own(D.sections[i])); const often = all.filter((i) => own(D.sections[i])[1] >= OWN); if (often.length) all = often; }
  else all = all.filter((i) => D.sections[i].buses >= SOLID && D.sections[i].held);
  order = all.sort((a, b) => val(D.sections[b]) - val(D.sections[a]) || D.sections[b].buses - D.sections[a].buses).slice(0, routeSel ? Infinity : SHOWN); pos = []; order.forEach((i, r) => (pos[i] = r));
  const top = Math.max(order.length ? val(D.sections[order[0]]) : 0, routeSel ? 25 : 0.5), raw = top / 5, mag = 10 ** Math.floor(Math.log10(raw));
  step = routeSel ? TIME.find((x) => x >= raw) || TIME.at(-1) : [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * mag >= raw) * mag;
  const n = Math.max(2, Math.min(5, Math.ceil(top / step)));
  tones = Array.from({ length: n }, (_, i) => LOST[Math.round((i * 4) / (n - 1))]);
  $('fixkey').replaceChildren(el('b', { textContent: routeSel ? `Time a typical route ${routeSel} bus loses here` : `Buses held up here ${when()}` }),
    el('div', { class: 'scale' }, ...tones.map((c, i) => { const sw = el('i'); sw.style.background = c; return el('span', {}, sw, (!i ? '0' : routeSel ? tick(i * step) : nice(i * step)) + (i === tones.length - 1 ? '+' : '')); })),
    el('p', { textContent: (routeSel ? 'Against a good run on the same piece of road.' : 'Held up: the bus loses 1 minute or more on this piece of road.') + ' The numbers on the map match the list.' }));
}
const tone = (s) => tones[Math.min(tones.length - 1, Math.floor(val(s) / step))];
const badge = (i) => { const b = el('span', { class: 'rank', textContent: pos[i] + 1 }); b.style.borderColor = tone(D.sections[i]); return b; };
// is the cause the road, or one route? A route counts as slowed down when its buses lose 30 seconds or more here on average.
const LEAN = {
  road: (s) => `${s.lean.slow} of the ${s.lean.tested} routes seen often enough here are slowed down. When most routes are slow at the same place, the road is the likely cause.`,
  route: (s) => `Only ${s.lean.slow} of the ${s.lean.tested} routes seen often enough here ${s.lean.slow === 1 ? 'is' : 'are'} slowed down. The others get through fine, so the cause is more likely ${s.lean.slow === 1 ? 'that route' : 'those routes'} than the road.`,
  few: (s) => `None of the ${s.lean.tested} routes seen often enough here is slowed down on a typical run. The time is lost on a few bad runs, so neither the road nor one route stands out yet.`,
  one: () => 'Only 1 route was seen often enough here, so we cannot tell if the cause is the road or that route.'
};
function detail() {
  if (picked == null) return $('detail').replaceChildren(...(order.length ? [el('h3', { textContent: 'No piece of road picked' }), el('p', { class: 'soft', textContent: `Each line on the map is the road between 2 stops. Click a line or a row in the list${routeSel ? ` to see what route ${routeSel} loses there and which other routes share it` : ' to see how many buses are held up there and which routes pass'}. Click it again to let go.` })] : [el('p', { textContent: 'No piece of road to show.' })]));
  const s = D.sections[picked], f = s.fix.find((x) => x.share === share), d = denom(), mine = routeSel && own(s), part = Math.round((100 * s.held) / s.buses), q = (t) => el('p', { class: 'q', textContent: t });
  const num = (n, label) => el('div', {}, el('b', { textContent: n }), el('span', { textContent: label }));
  const range = el('input', { type: 'range', min: 25, max: 100, step: 25 });
  range.value = share * 100;
  range.setAttribute('aria-label', 'How much of the lost time the fix wins back, in percent');
  range.oninput = () => { share = range.value / 100; foldOpen = true; detail(); $('detail').querySelector('input').focus(); };
  const PART = ['the morning peak, 6 to 9 am', 'the daytime, 9 am to 3 pm', 'the afternoon peak, 3 to 7 pm', 'the evening and night, 7 pm to 6 am'];
  const parts = s.slots.map(([sec, n], k) => ({ sec, n, k })).filter((x) => x.n >= 5).sort((x, y) => y.sec - x.sec), worst = parts[0];   // a time of day counts with at least 5 buses
  const chip = ([r, n, sec]) => { const b = el('button', { type: 'button', class: 'chip', title: r === routeSel ? 'Back to all routes' : `Look at the pieces of road of route ${r}`, onclick: () => setMode(r === routeSel ? '' : r) }, el('b', { textContent: r }), ` ${secs(sec)}`, el('small', { textContent: ` (${n} ${n === 1 ? 'bus' : 'buses'})` })); b.setAttribute('aria-pressed', r === routeSel); return b; };
  const fold = el('details', { class: 'fold' }, el('summary', { textContent: 'What would a fix here give back?' }),
    el('label', { class: 'slider' }, `Suppose a fix${D.mode === 'bus' ? ' (a bus lane, better signals)' : ''} removes ${share * 100}% of the time lost here. Slide to try a smaller fix.`, range),
    el('div', { class: 'nums' }, num(nice(f.minutes / d), `minutes saved ${when()}, all buses added up`), num(nice(f.fixed / d), `late arrivals back on time ${when()}`), num(nice(s.buses / d), `buses pass here ${when()}`)));
  fold.open = foldOpen; fold.ontoggle = () => { foldOpen = fold.open; };
  // everything that is not needed at first sight sits in one fold
  const line = (t) => el('p', { class: 'soft', textContent: t }), others = s.routes.length > 1;
  const more = el('details', { class: 'fold' }, el('summary', { textContent: 'More about this piece' }),
    line(mine ? `Held up here: ${nice(s.held / d)} buses ${when()}, ${part}% of those that pass. Held up means the bus loses 1 minute or more.` : `${nice(s.buses / d)} buses pass here ${when()}.`),
    line(`A bad run: 1 bus in 10 loses ${secs(s.bad)} or more here.`),
    line(parts.length > 1 ? `Slowest time of day: ${PART[worst.k]}. A typical bus then loses ${secs(worst.sec)}.` : 'Too few buses to compare the times of day.'),
    el('p', { class: 'soft' }, el('b', { textContent: 'Is it the road, or one route? ' }), LEAN[s.lean.kind](s)));
  more.open = moreOpen; more.ontoggle = () => { moreOpen = more.open; };
  $('detail').replaceChildren(...[
    el('h3', {}, badge(picked), s.name),
    el('p', { class: 'soft', textContent: `${s.km} km of road. ${fmt(s.buses)} buses seen here so far, on ${s.routes.length} ${s.routes.length === 1 ? 'route' : 'routes'}.` }),
    mine ? el('div', { class: 'nums' + (others ? ' three' : ' two') }, num(secs(mine[2]), `a typical route ${routeSel} bus loses this much here`), others ? num(secs(s.typical), 'a typical bus of all routes here, to compare') : null, num(fmt(mine[1]), `route ${routeSel} ${mine[1] === 1 ? 'bus' : 'buses'} seen here`))
      : el('div', { class: 'nums three' }, num(nice(s.held / d), `buses held up ${when()}: each loses 1 minute or more here`), num(part + '%', 'of the buses that pass here'), num(secs(s.typical), 'a typical bus loses this much here')),
    s.parts ? el('p', { class: 'soft', textContent: s.parts.stand + s.parts.standTypical + s.parts.moveTypical === 0 ? 'A typical bus loses nothing here, standing or moving.'
      : `Standing or moving: ${s.parts.stand}% of the time lost here is lost standing at ${s.parts.at}, longer than is usual there; ${100 - s.parts.stand}% moving. A typical bus: ${secs(s.parts.standTypical)} standing, ${secs(s.parts.moveTypical)} moving.` }) : null,
    ...(others || !mine ? [q(`Routes here, and what their typical bus loses (${s.routes.length})`), el('div', { class: 'chips' }, ...s.routes.map(chip))] : []),
    more, fold].filter(Boolean));
}
let moreOpen = false;
let foldOpen = false;
function list() {
  const top = Math.max(order.length ? val(D.sections[order[0]]) : 0, 1), n = showAll ? order.length : 8;
  $('listhead').textContent = words(routeSel ? `Route ${routeSel}: where its typical bus loses the most time (${order.length} pieces of road)` : 'Pieces of road that hold up the most buses');
  $('list').replaceChildren(...order.slice(0, n).map((i) => {
    const s = D.sections[i], bar = el('i'); bar.style.width = (100 * val(s)) / top + '%'; bar.style.background = tone(s);
    const b = el('button', { type: 'button', onclick: () => tap(i, true) }, badge(i), el('span', { textContent: s.name }), el('span', { class: 'num', textContent: shown(s) }), el('span', { class: 'bar' }, bar));
    b.setAttribute('aria-pressed', i === picked);
    return el('li', {}, b);
  }));
  $('more').hidden = order.length <= 8;
  $('more').textContent = showAll ? 'Show fewer' : `Show all ${order.length}`;
}
// The 2 directions of a road share one centre line. Move each line a few pixels to its left (buses drive on the left), so both can be seen.
function shifted(path, px) {
  const z = map.getZoom(), p = path.map((q) => map.project(q, z));
  return p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1; return map.unproject(L.point(q.x + (dy / n) * px, q.y - (dx / n) * px), z); });
}
function middle(p) {
  let len = 0; const d = p.slice(1).map((q, i) => (len += map.distance(p[i], q))), half = len / 2, k = Math.max(0, d.findIndex((x) => x >= half));
  const a = p[k], b = p[k + 1] || a, seg = d[k] - (k ? d[k - 1] : 0), t = seg ? (half - (d[k] - seg)) / seg : 0;
  return L.latLng(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t);
}
function place() { for (const s of S.values()) { const p = shifted(s.path, 4); s.halo.setLatLngs(p); s.line.setLatLngs(p); s.pin.setLatLng(middle(p)); } }
// the lines of the sections now in the list; the worst one is drawn last, on top
function lines(fit) {
  scale();
  for (const s of S.values()) { s.halo.remove(); s.line.remove(); s.pin.remove(); } S.clear();
  for (let r = order.length - 1; r >= 0; r--) {
    const i = order[r], s = D.sections[i], path = s.path || [s.a, s.b];
    S.set(i, { path, halo: L.polyline(path, { color: '#fff', weight: 9, opacity: 0.95, interactive: false }).addTo(map), line: L.polyline(path, { color: tone(s), weight: 5, bubblingMouseEvents: false }).bindTooltip(() => el('span', { textContent: `${pos[i] + 1}. ${s.name}: ${routeSel ? `a typical route ${routeSel} bus loses ${shown(s)}` : `${shown(s)}, buses held up`}` }), { sticky: true }).on('click', () => tap(i)).addTo(map),
      pin: L.marker(path[0], { icon: pin(badge(i), r < 8 ? '' : 'far'), zIndexOffset: 1000 - r * 10, keyboard: false }).on('click', () => tap(i)).addTo(map) });
  }
  if (fit && order.length) map.fitBounds(L.latLngBounds(order.slice(0, routeSel ? order.length : 8).flatMap((i) => S.get(i).path)), { padding: [30, 30], maxZoom: 15, animate: false });
  place();
  if (!S.has(picked)) picked = null;
  light();
}
function light() {
  for (const [i, s] of S) { const on = i === picked; s.halo.setStyle({ color: on ? INK : '#fff', weight: on ? 12 : 9 }); s.line.setStyle({ weight: on ? 6 : 5 }); s.pin.getElement()?.classList.toggle('on', on); s.pin.setZIndexOffset(on ? 2000 : 1000 - pos[i] * 10); if (on) { s.halo.bringToFront(); s.line.bringToFront(); } }
  detail(); list();
}
const tap = (i, move) => pick(i === picked ? null : i, move);   // a click on the picked piece lets go of it
function pick(i, move) { picked = i; light(); if (move && i != null) map.setView(S.get(i).line.getBounds().getCenter(), Math.max(map.getZoom(), 14), { animate: !calm }); }
const HINT = { road: 'The pieces of road that hold up the most buses, all routes together. Held up means: the bus loses 1 minute or more there.', bus: 'The pieces of road of one route. On top: the piece where a typical bus of that route loses the most time.' };
function setMode(r) {   // '' = by road, a route name = by bus route
  routeSel = r; if (r) lastRoute = r;
  $('m-road').setAttribute('aria-pressed', !r); $('m-bus').setAttribute('aria-pressed', !!r); $('pickwrap').hidden = !r; if (r) $('pickroute').value = r;
  $('modehint').textContent = words(HINT[r ? 'bus' : 'road']);
  showAll = false; lines(true);
}
let mapOf = null;   // the view the map was filled for
function fix() {
  if (mapOf === D) return;
  if (!map) {
    map = L.map('map'); base(map);
    map.on('zoomend', place); map.on('click', () => { if (picked != null) pick(null); });
    $('showbuses').onchange = buses;
    $('pickroute').onchange = () => setMode($('pickroute').value);
    $('m-road').onclick = () => setMode(''); $('m-bus').onclick = () => setMode(lastRoute || firstRoute());
    $('more').onclick = () => { showAll = !showAll; list(); };
  }
  mapOf = D; map.setView(home(), D.area === 'all' ? 10 : 12, { animate: false });
  const none = !D.sections.length; for (const k of ['fixkey', 'rankby', 'modes']) $(k).hidden = none;
  $('pickroute').replaceChildren(...roadRoutes().map((r) => el('option', { value: r, textContent: r })));
  if (!none) return setMode(routeSel);
  lines(false); $('detail').replaceChildren(el('p', { textContent: 'Not enough buses seen yet. A piece of road needs at least 8 buses before it is judged.' }));
}
const roadRoutes = () => [...new Set(D.sections.flatMap((s) => s.routes.map((x) => x[0])))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
function firstRoute() { const names = roadRoutes(); return (D.rank || []).find((r) => r.trips >= SOLID && names.includes(r.route))?.route || names[0]; }   // the route that ends late most often

// ---- right now
// the view on show: one kind of vehicle and, for buses, one area. Brisbane is everything within D.inner metres of the city centre; further out the nearest centre decides.
const areaOf = (p) => { if (metres(D.city, p) <= D.inner) return 'brisbane'; let best; for (const [id, , at] of D.areas) { const m = metres(at, p); if (!best || m < best.m) best = { m, id }; } return best.id; };
const inView = (v) => v.mode === D.mode && (D.area === 'all' || areaOf([v.lat, v.lon]) === D.area);
const home = () => (D.area !== 'all' && D.areas.find((a) => a[0] === D.area)?.[2]) || D.city;
let LIVE = null;   // the last answer of the feed: every kind of vehicle is in it
function tally(l) {
  const here = l.vehicles.filter(inView);
  const b = D.area === 'all' ? l.modes.find((m) => m.mode === D.mode) || { running: 0, late: 0 } : { running: here.length, late: here.filter((v) => v.delay > 300).length };
  $('live').replaceChildren(el('b', { textContent: fmt(b.running) }), words(b.running === 1 ? ' bus running now, ' : ' buses running now, '), el('b', { textContent: fmt(b.late) }), ' over 5 min late');
}
async function now() {
  if (!D) return null;
  try { const l = await get('/api/live'); LIVE = { l, at: Date.now() }; tally(l); return l; }
  catch { LIVE = null; $('live').textContent = 'The live feed is not answering.'; return null; }
}
async function buses() {
  clearInterval(busTimer); busLayer?.remove(); busLayer = null;
  if (!$('showbuses').checked) return;
  const draw = async () => {
    const l = await now();
    if (!l || !$('showbuses').checked) return;
    busLayer?.remove();
    busLayer = L.layerGroup(l.vehicles.filter(inView).map((v) => {
      const late = v.delay > 300, state = v.delay == null ? 'no time known' : late ? Math.round(v.delay / 60) + ' min late' : 'not late';
      return L.circleMarker([v.lat, v.lon], { radius: late ? 6 : 3.5, color: '#fff', weight: 1.5, fillColor: late ? TONE.l2[0] : GREY, fillOpacity: 1 }).bindTooltip(el('span', { textContent: `${v.short}: ${state}${v.next ? ', next ' + v.next : ''}` }));
    })).addTo(map);
  };
  await draw();
  busTimer = setInterval(() => document.hidden || draw(), 30000);
}

// ---- shared: the stop patterns, their stops, and one file per pattern (read when it is needed)
// IX: every stop pattern. IXS: the patterns of the kind of vehicle on show (A to B may leave the area, so the area does not narrow it).
let IX, IXS, ST, ixP, stP; const files = new Map();
const index = () => (ixP ||= get('data/routes.json').then((x) => { IX = x; narrow(); return x; })), stopList = () => (stP ||= get('data/stops.json').then((x) => (ST = x)));
const narrow = () => { IXS = IX.filter((l) => (l.mode || 'bus') === D.mode); };
const file = async (n) => { if (!files.has(n)) files.set(n, await get(`data/route/${n}.json`)); return files.get(n); };
const mark = (c, w) => { const i = el('i'); i.style.background = c; if (w) i.style.width = w + 'px'; return i; };

// ---- 2. A to B: from any place to any place by bus, direct or with one change. The choosing is done in plan.js.
let G, goMap, goLayer, goReady, armed = null, turn = 0; const pins = {}, known = new Map();
// the road of a pattern between 2 of its stops
function piece(path, a, b) {
  if (!path) return [a, b];
  const near = (p, from) => { let k = from, best = Infinity; for (let i = from; i < path.length; i++) { const m = metres(p, path[i]); if (m < best) { best = m; k = i; } } return k; };
  const i = near(a, 0), j = near(b, i);
  return j > i ? [a, ...path.slice(i, j + 1), b] : [a, b];
}
// the places that can be typed: well known places first, then every stop that was seen
let plP; const places = () => (plP ||= stopList().then(() => { for (const p of D.places) known.set(p.id, p.at); for (const id in ST) if (!known.has(ST[id][0])) known.set(ST[id][0], [ST[id][1], ST[id][2]]); }));
const suggest = (box) => { const w = box.value.toLowerCase().split(/\s+/).filter(Boolean), hit = []; for (const n of known.keys()) { const low = n.toLowerCase(); if (w.every((x) => low.includes(x))) { hit.push(n); if (hit.length === 12) break; } } $('places').replaceChildren(...hit.map((n) => el('option', { value: n }))); };
const nearest = (at) => { let best = null; for (const id in ST) { const m = metres(at, [ST[id][1], ST[id][2]]); if (!best || m < best.m) best = { m, id }; } return `Point on the map, ${Math.round(best.m / 10) * 10} m from ${ST[best.id][0]}`; };
function go() {
  return (goReady ||= (async () => {
    await Promise.all([index(), places()]);
    goMap = L.map('gomap').setView(home(), 12); base(goMap);
    const off = (why) => { for (const x of document.querySelectorAll('#go .filters input, #go .filters select, #go .filters button')) x.disabled = true; $('goout').replaceChildren(el('p', { class: 'empty', textContent: why })); };
    if (!IX.length) return off('Not enough trips seen yet. Each route needs at least 5.');
    const top = IXS[0] || IX[0], ends = (D.start || []).length === 2 && D.start.every((n) => known.has(n)) ? D.start : [ST[top.ids[0]]?.[0], ST[top.ids.at(-1)]?.[0]];
    if (!known.has(ends[0]) || !known.has(ends[1])) return off('Not enough trips seen yet. Each route needs at least 5.');
    G = { A: { at: known.get(ends[0]), name: ends[0] }, B: { at: known.get(ends[1]), name: ends[1] } };
    for (const [k, box, btn] of [['A', $('from'), $('pinA')], ['B', $('to'), $('pinB')]]) {
      pins[k] = L.marker(G[k].at, { icon: pin(`<div class="end">${k}</div>`, '', 24), draggable: true, zIndexOffset: 3000, title: `Drag to move ${k}` }).addTo(goMap).on('dragend', () => { const p = pins[k].getLatLng(); set(k, [p.lat, p.lng]); });
      box.value = G[k].name;
      box.oninput = () => { suggest(box); if (known.has(box.value)) set(k, known.get(box.value), box.value); };
      box.onchange = () => { if (known.has(box.value)) set(k, known.get(box.value), box.value); else box.value = G[k].name; };
      box.onfocus = () => box.select();
      btn.onclick = () => arm(armed === k ? null : k);
    }
    goMap.on('click', (e) => { if (armed) { const k = armed; arm(null); set(k, [e.latlng.lat, e.latlng.lng]); } });
    $('by').onchange = find; $('change').onchange = find;
    $('gpsA').onclick = () => locate($('gpsA'), (at) => { $('gonote').hidden = true; set('A', at, 'My location'); }, (why) => { $('gonote').hidden = false; $('gonote').textContent = why; });
    await find();
  })());
}
// the browser's own location: asked only when a button is pressed, used in the page only
function locate(btn, ok, fail) {
  if (!navigator.geolocation) return fail('This browser cannot give a location. Type a place or set it on the map.');
  btn.disabled = true;
  navigator.geolocation.getCurrentPosition((p) => { btn.disabled = false; ok([p.coords.latitude, p.coords.longitude]); },
    () => { btn.disabled = false; fail('The browser did not give your location (not allowed, or not found). Type a place or set it on the map.'); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
}
function arm(k) { armed = k; $('pinA').setAttribute('aria-pressed', k === 'A'); $('pinB').setAttribute('aria-pressed', k === 'B'); $('gomap').classList.toggle('aim', !!k); }
function set(k, at, name) { name ||= nearest(at); G[k] = { at, name }; pins[k].setLatLng(at); $(k === 'A' ? 'from' : 'to').value = name; find(); }
// One choice is a list of legs (1 bus = 1 leg). Where several routes run between the same 2 stops, any of them will do (leg.any).
const linesOf = (l) => [...new Set([IX[l.pat].short, ...(l.any || []).map((y) => IX[y.pat].short)])];
let MIX = false;   // A to B is looking at every kind of vehicle: each leg then says its kind
const busName = (l) => { const s = linesOf(l); return `${MIX ? lit(VOC[IX[l.pat].mode || 'bus'].one) + ' ' : ''}route ${s[0]}` + (s.length > 1 ? ` (or ${s.slice(1, 5).join(', ')}${s.length > 5 ? ` and ${s.length - 5} more` : ''})` : ` to ${IX[l.pat].head}`); };
const shortName = (l) => { const s = linesOf(l); return s.slice(0, 3).join(' or ') + (s.length > 3 ? ` or ${s.length - 3} more` : ''); };
// minutes between 2 buses at the stop where this leg starts, counting every route that will do
function gapAt(l, when) {
  const t = []; for (const y of l.any || [l]) for (const r of files.get(y.pat).runs) if (r.p[y.i] != null && (when === 'all' || slot(r.b + r.p[y.i]) === when)) t.push(r.b + r.p[y.i]);
  return every(t);
}
async function find() {
  const my = ++turn, { A, B } = G, out = $('goout'), bv = $('by').value, by = /^\d\d:\d\d/.test(bv) ? bv.slice(0, 2) * 3600 + bv.slice(3, 5) * 60 : null, when = by == null ? 'all' : slot(by + 50400), change = $('change').value !== 'no';
  const any = true, IXG = IX, one = 'service', many = 'services'; MIX = true;   // every kind of vehicle, always: each leg says its own kind
  const c = candidates(A.at, B.at, IXG, ST), direct = c.list.sort((x, y) => IX[y.pat].trips - IX[x.pat].trips).slice(0, 60).map((x) => ({ legs: [{ pat: x.pat, i: x.i, j: x.j }], wa: x.wa, wb: x.wb, x: [] }));
  let via = [], ring = c.ring;
  if (change) for (const r of c.ring ? [Math.min(c.ring, 1000)] : RINGS.slice(0, 2)) { via = changes(A.at, B.at, IXG, ST, r); if (via.length) { ring ||= r; break; } }
  await Promise.all([...new Set([...direct, ...via].flatMap((o) => o.legs.flatMap((l) => (l.any || [l]).map((y) => y.pat))))].map(file));
  if (my !== turn) return;   // the places changed while the files were on their way
  const v0 = V, s0 = SWAP; speak('bus'); try {   // no word swap here: the texts below fit every kind
  const res = plans([...direct, ...via], (n) => files.get(n).runs, 'all'), seen = new Set(), walkAll = walkMin(metres(A.at, B.at));
  const sid = (l, k) => IX[l.pat].ids[k], stop = (l, k) => ST[sid(l, k)][0], bestDirect = res.rows.find((r) => r.legs.length === 1);
  const rows = res.rows.filter((r) => {
    if (r.legs.length > 1 && bestDirect && r.door > bestDirect.door + 15) return false;   // a change that is over 15 minutes slower than the best direct bus is not worth showing
    const k = r.legs.map((l) => (r.legs.length === 1 ? IX[l.pat].short : '') + '|' + sid(l, l.i) + '|' + sid(l, l.j)).join('>'); return !seen.has(k) && seen.add(k);
  }).slice(0, 10);
  // "Arrive by": for each way the departures that make it and how sure each is; the way that lets you leave latest comes first
  if (by != null) {
    for (const r of rows) { r.by = arriveBy(r.obs, r.walkA, r.walkB, by); r.safe9 = r.by.find((x) => x.sure >= 90); r.first = Math.min(...r.obs.map((o) => o[0])); }
    const rank = (r) => (r.safe9 ? r.safe9.leave - (r.safe9.n < 10 ? 600 : 0) : -1);   // a departure judged on fewer than 10 journeys must let you leave over 10 minutes later to come first
    rows.sort((x, y) => rank(y) - rank(x) || (y.by[0]?.sure || 0) - (x.by[0]?.sure || 0) || x.door - y.door);
  }
  const far = ring > 600 ? ` No ${any ? '' : 'bus '}stops within 600 m of both places, so this looks up to ${ring / 1000} km away.` : '';
  if (!rows.length) {
    goLayer?.remove(); goMap.fitBounds(L.latLngBounds([A.at, B.at]), { padding: [60, 60], maxZoom: 15, animate: false });
    return out.replaceChildren(el('p', { class: 'empty', textContent: (c.ring || via.length ? `${up(many)} run between these 2 places, but fewer than 4 of them were seen so far.` : change ? `No ${one} was seen that goes from A to B, direct or with 1 change${any ? '' : ' of bus'}, within about 1 km of both places.` : `No ${one} was seen that goes from A to B without a change, within 1.5 km of both places.`) + (walkAll <= 45 ? ` Walking the whole way takes about ${walkAll} minutes.` : '') }));
  }
  const head = (t, c2, tip) => el('th', { class: c2 || '', textContent: t, ...(tip ? { title: tip } : {}) }), card = el('div', { class: 'steps' });
  let picked2 = 0, allWays = false;
  const trs = rows.map((r, k) => {
    const a = r.legs[0], z = r.legs.at(-1), direct1 = r.legs.length === 1;
    const tr = el('tr', { tabIndex: 0 },
      el('td', {}, el('b', { textContent: direct1 ? IX[a.pat].short : r.legs.map(shortName).join(', then ') }), el('small', { textContent: direct1 ? 'to ' + IX[a.pat].head : `change at ${stop(a, a.j)}` })),
      el('td', { textContent: stop(a, a.i) }), el('td', { class: 'wide', textContent: stop(z, z.j) }),
      ...(by == null ? [el('td', { class: 'n', textContent: r.walkA + r.usual + r.walkB + ' min' }), el('td', { class: 'n' }, el('b', { textContent: r.door + ' min' }))]
        : [el('td', { class: 'n' }, el('b', { textContent: r.by.length ? hd((r.safe9 || r.by[0]).leave) : 'none' })), el('td', { class: 'n', textContent: r.by.length ? ((x) => (x.n < 10 ? `${x.ok} of ${x.n}` : x.sure + '%'))(r.safe9 || r.by[0]) : '' })]));
    tr.onclick = () => show(k, true); tr.onkeydown = (e) => { if (e.key === 'Enter') show(k, true); };
    return tr;
  });
  // 5 ways at first: the rest behind a link
  const body = el('tbody'), moreWays = el('button', { class: 'link', type: 'button', onclick: () => { allWays = !allWays; fill(); } });
  const fill = () => { body.replaceChildren(...(allWays ? trs : trs.slice(0, 5))); moreWays.hidden = trs.length <= 5; moreWays.textContent = allWays ? 'Show the 5 fastest only' : `Show all ${trs.length}`; };
  out.replaceChildren(...[
    res.wide ? el('p', { class: 'soft', textContent: `Too few ${many} at this time of day, so this shows the whole day.` }) : null,
    far ? el('p', { class: 'soft', textContent: far.trim() }) : null,
    card,
    rows.length > 1 ? el('h2', { class: 'sub', textContent: `${rows.length} ways found, ${by == null ? 'fastest first' : 'the one that lets you leave latest first'}. Click one for its steps.` }) : null,
    rows.length > 1 ? el('table', { class: 'rows' }, el('thead', {}, el('tr', {}, head(any ? 'Route' : 'Bus'), head('Get on at'), head('Get off at', 'wide'), ...(by == null ? [head('Usually', 'n', 'Door to door, walking included: the middle of what really happened'), head('Allow', 'n', 'Door to door, walking included: this was enough 9 times out of 10')]
      : [head('Leave by', 'n', 'When to leave A, the walk to the first stop included'), head('In time', 'n', 'How often that departure got there by the time you gave')]))), body) : null,
    rows.length > 1 ? moreWays : null
  ].filter(Boolean));
  fill(); show(0, true);

  // the steps of one way: walk, ride, change, wait, ride, walk. The minutes are the middle of what really happened.
  function steps(r, k) {
    const li = (min, ...kids) => el('li', {}, el('b', { class: 'min', textContent: min + ' min' }), el('div', {}, ...kids.filter((x) => x != null))), b = (t) => el('b', { textContent: t }), sm = (t) => el('small', { textContent: t });
    const a = r.legs[0], items = [li(r.walkA, 'Walk to ', b(stop(a, a.i)))], links = [];
    const them = any ? lit(VOC[IX[a.pat].mode || 'bus'].many) : 'buses';   // a direct ride with any mix: say which kind it is
    r.legs.forEach((l, q) => {
      if (q) {
        const w = walkMin(r.x[q - 1]);
        items.push(li(w, any ? 'Get off and change: ' : 'Get off and change bus: ', w ? 'walk to ' : 'stay at this stop', w ? b(stop(l, l.i)) : null));
        items.push(li(r.waits[q - 1].usual, `Wait for ${busName(l)}`, sm(`1 time in 10 the wait is ${r.waits[q - 1].bad} min or more.`)));
      }
      const g = gapAt(l, when), n = l.j - l.i;
      items.push(li(r.rides[q].usual, 'Take ', b(busName(l)), ', get off at ', b(stop(l, l.j)), sm(`${n} ${any ? lit(n === 1 ? 'stop' : 'stops') : n === 1 ? 'stop' : 'stops'}${g ? `, ${any ? 'one' : 'a bus'} about every ${g} min` : ''}.`)));
      if (!q) links.push(el('button', { class: 'go', type: 'button', textContent: 'When is the next one?', onclick: () => openCatch(l.pat, l.i, A) }));
      links.push(el('button', { class: 'go', type: 'button', textContent: `Route ${IX[l.pat].short}: late or early at each ${any ? lit('stop') : 'stop'}`, onclick: () => openTrip([l.pat, l.i, l.j]) }));
    });
    items.push(li(r.walkB, 'Walk to ', b(/^(Point on the map|My location)/.test(B.name) ? 'B' : B.name)));
    const name = r.legs.length === 1 ? `Route ${IX[a.pat].short}` : 'Route ' + r.legs.map(shortName).join(', then ');
    // without a time: how long to allow. With "Arrive by": which departure to take, when to leave, and how sure that is
    const answer = () => {
      const p = (bold, rest) => el('p', { class: 'answer' }, el('b', { textContent: bold }), rest);
      if (by == null) return p(`${name}: allow ${r.door} minutes. `, `Usually about ${r.walkA + r.usual + r.walkB}. Walking is included.`);
      const at = stop(a, a.i), later = r.by.filter((x) => x !== r.safe9), often = (x) => (x.n < 10 ? `${x.ok} of the ${x.n} seen around that time were in time (few, so a first guess)` : `in time ${x.sure}% of the time, of ${x.n} seen around that time`), tell = (x) => `the ${hd(x.start)}: ${often(x)}, leave by ${hd(x.leave)}`;
      if (!r.by.length) return p(`${name}: nothing was seen that gets you there by ${hd(by)}. `, `The first one seen leaves ${at} at ${hd(r.first)}.`);
      if (!r.safe9) return p(`${name}: no departure makes ${hd(by)} 9 times out of 10. `, `At ${at}, ${later.map(tell).join('; ')}.`);
      return p(`${name}: leave by ${hd(r.safe9.leave)} to be there by ${hd(by)}. `, `Take the ${hd(r.safe9.start)} at ${at}: ${often(r.safe9)}.${later.length ? ` Later, ${later.map(tell).join('; ')}.` : ''}`);
    };
    card.replaceChildren(
      answer(),
      el('ol', {}, ...items),
      el('p', { class: 'soft', textContent: (by != null ? 'Each departure is judged on the journeys seen within an hour of it. Departure times are those of the days watched.' : r.n >= 10 ? `"Allow" was enough 9 times out of 10 (${r.n} ${r.legs.length === 1 ? them : 'connections'} seen).` : `Only ${r.n} ${r.legs.length === 1 ? them : 'connections'} seen so far, so this is a first guess.`)
        + (k === 0 && walkAll <= r.door ? ` Walking the whole way takes about ${walkAll} min, so the ${one} does not save time here.` : '') }),
      el('div', { class: 'acts row' }, ...links));
  }
  function show(k, fit) { as('bus', () => show0(k, fit)); }
  function show0(k, fit) {
    trs[picked2].classList.remove('on'); picked2 = k; trs[k].classList.add('on');
    const r = rows[k], pts = [A.at, B.at]; let at = A.at;
    steps(r, k);
    goLayer?.remove(); goLayer = L.layerGroup().addTo(goMap);
    const walk = (x, y) => L.polyline([x, y], { color: INK, weight: 3, dashArray: '2 7', interactive: false }).addTo(goLayer);
    r.legs.forEach((l, q) => {
      const F = files.get(l.pat), a = F.at[l.i], b = F.at[l.j], road = piece(F.path, a, b), last = q === r.legs.length - 1;
      walk(at, a); at = b; pts.push(a, b);
      L.polyline(road, { color: '#fff', weight: 9, opacity: 0.95, interactive: false }).addTo(goLayer); L.polyline(road, { color: '#2b4a6b', weight: 5, interactive: false }).addTo(goLayer);
      for (let i = l.i; i <= l.j; i++) if (F.at[i]) { const end = i === l.i || i === l.j; L.circleMarker(F.at[i], { radius: end ? 7 : 4, color: end ? '#2b4a6b' : '#fff', weight: end ? 3 : 1.5, fillColor: end ? '#fff' : '#2b4a6b', fillOpacity: 1 }).bindTooltip(el('span', { textContent: F.stops[i][0] + (i === l.i ? `: get on ${busName(l)}` : i === l.j ? (last ? ': get off' : any ? ': get off and change' : ': get off and change bus') : '') })).addTo(goLayer); }
      if (!last) L.marker(b, { icon: pin('<div class="chg">change</div>', '', 60, 16), interactive: false, keyboard: false }).addTo(goLayer);
    });
    walk(at, B.at);
    if (fit) goMap.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 16, animate: false });
  }
  } finally { V = v0; SWAP = s0; }
}

// ---- 3. late or early at each stop (one bus, stop by stop): how early or late is it at each stop between A and B, and where does that change?
const TONE = { e2: ['#1b64be', 'over 5 min early'], e1: ['#84b9f3', '1 to 5 early'], ok: ['#a3a9b0', 'within 1 min'], l1: ['#ee8f8f', '1 to 5 late'], l2: ['#c92a2b', 'over 5 min late'] };   // blue = early, grey = on time, red = late
const WORSE = '#c92a2b', BETTER = '#1b64be';
const cls = (m) => (m < -5 ? 'e2' : m < -1 ? 'e1' : m <= 1 ? 'ok' : m <= 5 ? 'l1' : 'l2');
const f1 = (m) => String(Math.round(Math.abs(m) * 10) / 10);
const say = (m) => (m == null ? 'not seen' : Math.abs(m) < 0.5 ? 'on time' : `${f1(m)} min ${m > 0 ? 'late' : 'early'}`);
const signed = (m) => (Math.abs(m) < 0.05 ? '0' : (m > 0 ? '+' : '\u2212') + f1(m));
const cap = (s) => s[0].toUpperCase() + s.slice(1), mid = (l) => { const a = l.slice().sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null; };
const KIND = {
  steady: 'On this route the bus is late by about the same amount each time. That leans towards a timetable that is too tight.',
  swings: 'On this route some trips are fine and some are not. That leans towards traffic, not the timetable.',
  fine: 'On this route most buses finish close to the timetable.',
  few: 'Fewer than 10 buses seen on this route, so this is only a first look.'
};
let P, Pn, T, tripMap, tripLayer, ready;
const NS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs, text) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, k === 'aria-label' ? words(attrs[k]) : attrs[k]); if (text != null) e.textContent = text; return e; }
/** The steps chart of one ride. rows = [{ i, v, from, step, ... }], v = minutes late (null = not seen). Returns { mark(k, on) } to light up one stop. */
function stepChart(rows, usual, name, onHover) {
  const box = $('tripchart'), W = Math.max(640, box.clientWidth - 2), H = Math.max(320, Math.min(500, $('tripside').clientHeight - $('tripkey').offsetHeight - 50)), m = { l: 64, r: 16, t: 26, b: 132 };
  const seen = rows.filter((x) => x.v != null), lo = Math.min(-1, ...seen.map((x) => x.v - 0.5)), hi = Math.max(3, ...seen.map((x) => x.v + 0.5)), span = hi - lo, tick = [0.5, 1, 2, 5, 10, 20].find((s) => span / s <= 7) || 30;
  const band = (W - m.l - m.r) / rows.length, bw = Math.max(3, Math.min(30, band * 0.66)), cx = (k) => m.l + band * (k + 0.5), y = (v) => m.t + ((H - m.t - m.b) * (hi - v)) / span, foot = H - m.b;
  const g = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `Minutes late at each stop from ${name(rows[0].i)} to ${name(rows.at(-1).i)}, drawn as steps. The same numbers are in the table below.` });
  const bands = rows.map((_, k) => g.appendChild(sv('rect', { x: m.l + band * k, y: m.t - 8, width: band, height: foot - m.t + 20, fill: 'transparent', rx: 3 })));
  for (let v = Math.ceil(lo / tick) * tick; v <= hi + 1e-9; v += tick) g.append(sv('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: Math.abs(v) < 1e-9 ? '#8b939b' : '#e7e9ec' }), sv('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, Math.abs(v) < 1e-9 ? '0' : signed(v)));
  g.append(sv('text', { x: 4, y: 12 }, 'minutes late (below 0 = early)'));
  if (hi >= 5.5) g.append(sv('line', { x1: m.l, x2: W - m.r, y1: y(5), y2: y(5), stroke: '#5f6670', 'stroke-dasharray': '5 4' }));
  const big = seen.filter((x) => x.step >= 0.5).sort((a, b) => b.step - a.step)[0], every = Math.ceil(17 / band);
  let prev = null;
  rows.forEach((row, k) => {
    const x = cx(k), last = k === rows.length - 1;
    g.append(sv('circle', { cx: x, cy: foot + 12, r: Math.min(5.5, Math.max(3, band * 0.3)), fill: row.v == null ? '#fff' : TONE[cls(row.v)][0], stroke: row.v == null ? GREY : '#fff', 'stroke-width': 1.5 }));
    if (k % every === 0 || last) { const full = name(row.i).replace(/,? (stop|platform) [\w/]+$/i, ''), t = sv('text', { x: x + 4, y: foot + 28, 'text-anchor': 'end', transform: `rotate(-45 ${x + 4} ${foot + 28})` }, full.length > 19 ? full.slice(0, 18).trimEnd() + '\u2026' : full); if (k === 0 || last) t.setAttribute('class', 'strong'); g.append(t); }
    if (row.v == null) return;
    const a = y(row.from), b = y(row.v), up = row.v >= row.from;
    if (prev) g.append(sv('line', { x1: prev.x + bw / 2, x2: x - bw / 2, y1: a, y2: a, stroke: '#aab2ba' }));   // joins this bar to where the last one ended
    if (Math.abs(a - b) >= 1) g.append(sv('rect', { x: x - bw / 2, y: Math.min(a, b), width: bw, height: Math.abs(a - b), rx: Math.min(2, bw / 4), fill: row.step == null ? GREY : up ? WORSE : BETTER }));
    g.append(sv('line', { x1: x - bw / 2 - 1.5, x2: x + bw / 2 + 1.5, y1: b, y2: b, stroke: INK, 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
    if (row === big || last) g.append(sv('text', { x: last ? Math.min(x + bw / 2, W - 2) : x, y: up ? b - 8 : b + 16, 'text-anchor': last ? 'end' : 'middle', class: 'strong halo' }, row === big && !last ? `+${f1(row.step)}` : `${signed(row.v)} min`));
    prev = { x };
  });
  if (hi >= 5.5) g.append(sv('text', { x: m.l + 6, y: y(5) - 5, class: 'halo' }, 'late: over 5 min'));
  const tip = el('div', { class: 'tip', hidden: true });
  const mark = (k, on) => as(kindOf(Pn), () => {
    bands[k].setAttribute('fill', on ? '#e9edf2' : 'transparent'); tip.hidden = !on; if (!on) return;
    const row = rows[k], change = row.v == null ? '' : row.step == null ? 'First stop of this ride.' : Math.abs(row.step) < 0.05 ? 'No change on the way here.' : `${f1(row.step)} min ${row.step > 0 ? 'lost' : 'won back'} on the way here.`;
    tip.replaceChildren(el('b', { textContent: name(row.i) }), el('span', { textContent: cap(say(row.v)) + '. ' + change }), el('span', { textContent: usual ? (row.v == null ? '' : `6 of 10 buses: ${signed(row.lo)} to ${signed(row.hi)} min. ${row.n} buses seen.`) : row.plan == null ? '' : `Planned ${hm(row.plan)}.` }));
    tip.style.left = Math.max(4, Math.min(W - 250, cx(k) + (k > rows.length / 2 ? -250 - band / 2 : band / 2 + 6))) + 'px'; tip.style.top = m.t + 'px';
  });
  g.onpointermove = (e) => { const r = g.getBoundingClientRect(), k = Math.max(0, Math.min(rows.length - 1, Math.floor(((e.clientX - r.left) * (W / r.width) - m.l) / band))); if (k !== g.at) { if (g.at != null) onHover(g.at, false); g.at = k; onHover(k, true); } };
  g.onpointerleave = () => { if (g.at != null) onHover(g.at, false); g.at = null; };
  box.replaceChildren(g, tip);
  return { mark };
}


function life() {
  return (ready ||= (async () => {
    await index();
    if (!IX.length) { $('tripbody').hidden = true; $('tripempty').hidden = false; $('tripempty').textContent = 'Not enough trips seen yet. Each route needs at least 5.'; return; }
    as('bus', () => $('route').append(...routeGroups()));
    $('route').onchange = () => pickRoute(+$('route').value);
    $('sfrom').onchange = () => { T.a = +$('sfrom').value; if (T.b <= T.a) T.b = P.stops.length - 1; stopSelects(); runSelect(); drawTrip(true); };
    $('sto').onchange = () => { T.b = +$('sto').value; runSelect(); drawTrip(true); };
    $('run').onchange = () => { const v = $('run').value; T.run = v === 'usual' || v in DAYPART ? v : +v; drawTrip(false); };
    let wait; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (P && !$('life').hidden) drawTrip(false); }, 200); });
    if (!P) await pickRoute(firstPattern());   // the pattern of the view on show with the most trips seen (unless a pattern was asked for while this was loading)
  })());
}
async function openTrip([n, a, b]) {
  await index(); if (!IX[n]) return;
  open($('t-life')); await life(); await pickRoute(n, a, b);
}
async function pickRoute(n, a, b) {
  $('route').value = n;
  P = await file(n); Pn = n; tell($('life'), kindOf(n));
  T = { a: a ?? 0, b: b ?? P.stops.length - 1, run: 'usual' };
  stopSelects(); runSelect(); drawTrip(true); foreSetup();
}
const stopSelects = () => as(kindOf(Pn), stopSelects0);
function stopSelects0() {
  const opt = (i) => el('option', { value: i, textContent: `${i + 1}. ${P.stops[i][0]}` }), all = P.stops.map((_, i) => i);
  $('sfrom').replaceChildren(...all.slice(0, -1).map(opt)); $('sto').replaceChildren(...all.filter((i) => i > T.a).map(opt));
  $('sfrom').value = T.a; $('sto').value = T.b;
}
// one bus can only be picked when it was seen at both ends of the ride
const whole = () => P.runs.map((r, i) => i).filter((i) => P.runs[i].d[T.a] != null && P.runs[i].d[T.b] != null);
// "Which bus": the typical bus of the whole day, the typical bus of one time of day (when at least 5 were seen then), or one real bus
const DAYPART = { am: 'Morning, 6 to 9 am', day: 'Daytime, 9 am to 3 pm', pm: 'Afternoon, 3 to 7 pm', eve: 'Evening and night, 7 pm to 6 am' };
const runSelect = () => as(kindOf(Pn), runSelect0);
function runSelect0() {
  const ok = whole(), nowPart = slot(Date.now() / 1000), group = (label, kids) => (kids.length ? el('optgroup', { label }, ...kids) : null);
  const parts = Object.keys(DAYPART).map((w) => ({ w, n: P.runs.filter((r) => r.p[T.a] != null && slot(r.b + r.p[T.a]) === w).length })).filter((x) => x.n >= 5);
  $('run').replaceChildren(...[el('option', { value: 'usual', textContent: `The typical bus, whole day (middle of ${P.trips} seen)` }),
    group('The typical bus at one time of day', parts.map((x) => el('option', { value: x.w, textContent: `${DAYPART[x.w]}${x.w === nowPart ? ' (now)' : ''}: ${x.n} seen` }))),
    group('A bus that already ran (history, not live)', ok.map((i) => { const r = P.runs[i]; return el('option', { value: i, textContent: `${clock(r.b + r.p[T.a])}: ${say(r.d[T.b] / 60)}` }); }))].filter(Boolean));
  if (!(T.run === 'usual' || parts.some((x) => x.w === T.run) || ok.includes(T.run))) T.run = 'usual';
  $('run').value = T.run;
}
const SWINGS = 'On this route some trips are fine and some are not. That leans towards a cause that changes from trip to trip, not the timetable.';   // not a bus: traffic is not the likely cause
const drawTrip = (fit) => as(kindOf(Pn), () => drawTrip0(fit));
function drawTrip0(fit) {
  $('tripmapkey').replaceChildren(el('b', { textContent: 'The bus at each stop' }), ...Object.values(TONE).map(([c, t]) => el('span', {}, mark(c), t)));
  const part = T.run in DAYPART ? typical(P.runs, T.a, T.run) : null, usual = T.run === 'usual' || !!part, r = usual ? null : P.runs[T.run], idx = []; for (let i = T.a; i <= T.b; i++) idx.push(i);
  const line = (i) => { const [v, lo, hi, n] = part ? part.stops[i] || [null, null, null, 0] : P.stops[i].slice(1); return { i, v, lo, hi, n }; };
  const rows = idx.map((i) => (usual ? line(i) : { i, v: r.d[i] == null ? null : r.d[i] / 60, plan: r.p[i] == null ? null : r.b + r.p[i] }));
  const seen = rows.filter((x) => x.v != null), end = rows.at(-1), name = (i) => P.stops[i][0];
  // what each stop added: this stop minus the last stop where the bus was seen
  let last = null; for (const row of rows) { if (row.v == null) continue; row.from = last ? last.v : 0; row.step = last ? row.v - last.v : null; last = row; }

  // the numbers on top. The first one is the answer: how late is the bus where you get off?
  const took = (x) => (x.p[T.b] + x.d[T.b] - x.p[T.a] - x.d[T.a]) / 60, planned = (x) => (x.p[T.b] - x.p[T.a]) / 60, both = part ? part.runs.filter((x) => x.d[T.a] != null && x.d[T.b] != null) : usual ? whole().map((i) => P.runs[i]) : [r];
  const ride = mid(both.map(took)), plan = mid(both.map(planned)), late = seen.filter((x) => x.v > 5).length, early = seen.filter((x) => x.v < -1).length;
  const jump = seen.filter((x) => x.step != null).sort((x, y) => y.step - x.step)[0];
  const tile = (label, value, note, main) => { const t = el('div', { class: 'tile' + (main ? ' main' : '') }, el('span', { textContent: label, title: label }), el('b', { textContent: value }), el('small', { textContent: note, title: note })); if (main) t.style.borderLeftColor = TONE[main][0]; return t; };
  $('tripnums').replaceChildren(
    tile(`When it gets to ${name(T.b)}`, cap(say(end.v)), usual ? (end.v == null ? 'Too few buses seen there at this time of day.' : `6 of 10 buses: ${signed(end.lo)} to ${signed(end.hi)} min. ${end.n} buses seen.`) : `Planned ${hm(end.plan)}, came ${hm(end.plan + end.v * 60)}.`, cls(end.v)),
    tile('Time on the bus', ride == null ? 'no data' : `${Math.round(ride)} min`, ride == null ? 'No bus was seen at both stops.' : `Timetable: ${Math.round(plan)} min.`),
    tile('Stops reached over 5 min late', `${late} of ${seen.length}`, early ? `${early} ${early === 1 ? 'stop' : 'stops'} over 1 min early.` : 'No stop over 1 min early.'),
    tile('Most time lost in one step', jump && jump.step >= 0.5 ? `+${f1(jump.step)} min` : 'none', jump && jump.step >= 0.5 ? `On the way to ${name(jump.i)}.` : 'No step adds half a minute.'));

  // the steps chart: stops from left to right, minutes late going up. Each bar starts where the last one ended,
  // so the top of the last bar is how late the bus is at B.
  const chart = stepChart(rows, usual, name, (k, on) => hot(k, on));
  const th = (t, n) => el('th', { class: n ? 'n' : '', textContent: t }), td = (t, n) => el('td', { class: n ? 'n' : '', textContent: t });
  $('triptable').replaceChildren(el('table', {}, el('thead', {}, el('tr', {}, th('Stop'), th('Minutes late', 1), th('Change on the way here', 1), th(usual ? 'Buses seen' : 'Planned', 1))),
    el('tbody', {}, ...rows.map((row) => el('tr', {}, td(name(row.i)), td(row.v == null ? 'not seen' : signed(row.v), 1), td(row.step == null ? '' : signed(row.step), 1), td(usual ? row.n : row.plan == null ? '' : hm(row.plan), 1))))));
  $('tripkey').replaceChildren(el('span', {}, mark(WORSE), 'time lost on the way to this stop'), el('span', {}, mark(BETTER), 'time won back'), el('span', {}, mark(INK, 14), 'minutes late at this stop'),
    el('span', { textContent: part ? `The typical bus of ${PARTS[Object.keys(DAYPART).indexOf(T.run)]}: the middle one of the ${part.n} buses seen then, at each stop.` : usual ? `The typical bus is the middle one of all buses seen at each stop. ${P.kind === 'swings' && kindOf(Pn) !== 'bus' ? SWINGS : KIND[P.kind]}` : 'This is one bus. At its first stop an early bus counts as on time, because it waits there.' }));

  // the map: the road of this route, and one dot per stop
  if (!tripMap) { tripMap = L.map('tripmap').setView(home(), 12); base(tripMap); }
  tripLayer?.remove(); tripLayer = L.layerGroup().addTo(tripMap);
  if (P.path) { L.polyline(P.path, { color: '#fff', weight: 7, opacity: 0.9, interactive: false }).addTo(tripLayer); L.polyline(P.path, { color: GREY, weight: 3, interactive: false }).addTo(tripLayer); }
  P.at.forEach((p, i) => { if (p && (i < T.a || i > T.b)) L.circleMarker(p, { radius: 3, color: '#fff', weight: 1, fillColor: GREY, fillOpacity: 1 }).bindTooltip(el('span', { textContent: name(i) })).addTo(tripLayer); });
  const dots = rows.map((row, k) => {
    const p = P.at[row.i]; if (!p) return null;
    return L.circleMarker(p, { radius: 7, color: row.v == null ? GREY : '#fff', weight: 2, fillColor: row.v == null ? '#fff' : TONE[cls(row.v)][0], fillOpacity: 1 }).bindTooltip(el('span', { textContent: `${name(row.i)}: ${say(row.v)}` })).on('mouseover', () => hot(k, true, true)).on('mouseout', () => hot(k, false, true)).addTo(tripLayer);
  });
  for (const [i, letter] of [[T.a, 'A'], [T.b, 'B']]) if (P.at[i]) L.marker(P.at[i], { icon: pin(`<div class="end">${letter}</div>`, '', 24, 22), interactive: false, keyboard: false }).addTo(tripLayer);
  function hot(k, on, fromMap) {
    chart.mark(k, on); dots[k]?.setRadius(on ? 10 : 7);
    if (!fromMap) { if (on) dots[k]?.openTooltip(); else dots[k]?.closeTooltip(); }
  }
  const here = idx.map((i) => P.at[i]).filter(Boolean);
  if (fit && here.length) tripMap.fitBounds(L.latLngBounds(here), { padding: [40, 40], maxZoom: 15, animate: false });
}

// ---- 3b. a bus is late now: how late will it be further on? Buses that were about as late at the same stop tell (forecast in plan.js).
let FC = { k: 0, late: 3 }, liveNow = [];
const foreSetup = () => as(kindOf(Pn), foreSetup0);
function foreSetup0() {
  FC.k = T.a;
  $('fat').replaceChildren(...P.stops.slice(0, -1).map((s, i) => el('option', { value: i, textContent: `${i + 1}. ${s[0]}` }))); $('fat').value = FC.k; $('flate').value = FC.late;
  $('fbus').replaceChildren(el('option', { value: '', textContent: 'Looking for buses of this route...' }));
  $('fat').onchange = () => { FC.k = +$('fat').value; $('fbus').value = ''; drawFore(); };
  $('flate').oninput = () => { const v = parseFloat($('flate').value); if (Number.isFinite(v)) { FC.late = Math.max(-30, Math.min(120, v)); $('fbus').value = ''; drawFore(); } };
  $('fbus').onchange = () => { const v = liveNow[$('fbus').value]; if (!v) return; FC.k = v.k; FC.late = Math.round(v.late / 6) / 10; $('fat').value = FC.k; $('flate').value = FC.late; drawFore(); };
  drawFore(); liveBuses();
}
// the buses of this route that are on the road now and whose next stop is a stop of this pattern
async function liveBuses() {
  const mine = P, { ok: l, list } = await liveOf(P, kindOf(Pn)); if (P !== mine) return;
  const names = P.stops.map((s) => s[0]); liveNow = list;
  as(kindOf(Pn), () => $('fbus').replaceChildren(el('option', { value: '', textContent: !l ? 'The live feed is not answering' : liveNow.length ? `${liveNow.length} on the road now: pick one` : 'None on these stops right now' }),
    ...liveNow.map((v, i) => el('option', { value: i, textContent: `Next stop ${names[v.k]}: ${say(v.late / 60)}` }))));
}
// the vehicles of one stop pattern that are on the road now and whose next stop is a stop of that pattern: [{ k: that stop, late, due, at }]
async function liveOf(F, mode) {
  const l = await now(); if (!l) return { ok: false, list: [] };
  const names = F.stops.map((s) => s[0]);
  return { ok: true, list: l.vehicles.filter((v) => v.mode === mode && v.short === F.short && v.delay != null && names.indexOf(v.next) >= 0 && names.indexOf(v.next) < names.length - 1)
    .map((v) => ({ k: names.indexOf(v.next), late: v.delay, due: v.due, at: [v.lat, v.lon] })).sort((a, b) => a.k - b.k) };
}

// ---- 2b. catch a bus: the walk from where you are to the stop, how often the bus is on time there at this time of day, when the next one is expected, when to leave
let CP, Cn, Ck = 0, catchMap, catchLayer, catchReady, ME = null, NEAR = null, chosen = false, liveC = { ok: true, list: [] }, gpsNote = '';
// the pattern a view of "Your trip" starts with: the one of the kind and area on show with the most trips seen
const firstPattern = () => (IXS.find((l) => D.area === 'all' || l.area === D.area) || IXS[0] || IX[0]).n;
// the routes in a list: the ones near you (when given), then buses by area, then trains, ferries and trams. Called inside as('bus'): the words are written out.
function routeGroups(near, here) {
  const twice = {}; for (const l of IX) { const k = l.short + '|' + l.head; twice[k] = (twice[k] || 0) + 1; }
  const opt = (l, kind) => el('option', { value: l.n, textContent: `${kind ? VOC[l.mode || 'bus'].label + ' ' : ''}${l.short} to ${l.head}${twice[l.short + '|' + l.head] > 1 ? ` (${l.ids.length} ${VOC[l.mode || 'bus'].stops})` : ''}` });
  const group = (label, list) => (list.length ? el('optgroup', { label }, ...list.slice().sort((a, b) => a.short.localeCompare(b.short, 'en', { numeric: true }) || a.dir - b.dir || b.trips - a.trips).map((l) => opt(l))) : null);
  const bus = IX.filter((l) => (l.mode || 'bus') === 'bus'), ids = new Set(D.areas.map((a) => a[0]));
  return [here && here.length > 1 ? el('optgroup', { label: 'At this stop' }, ...here.map((n) => opt(IX[n], true))) : null, near ? el('optgroup', { label: 'Near you' }, ...near.map((l) => opt(l, true))) : null,
    ...D.areas.map(([id, name]) => group(`Bus: ${name}`, bus.filter((l) => l.area === id))), group('Bus: other', bus.filter((l) => !ids.has(l.area))),
    ...['train', 'ferry', 'tram'].map((m) => group(VOC[m].label, IX.filter((l) => l.mode === m)))].filter(Boolean);
}
// the routes with a stop within 600 m of where you are (else 1.5 km), nearest first (the last stop of a route does not count: nobody gets on there)
function nearRoutes() {
  if (!ME) return null;
  const far = []; for (const l of IX) { let d = Infinity; for (let i = 0; i < l.ids.length - 1; i++) { const s = ST[l.ids[i]]; if (s) { const m = metres(ME.at, [s[1], s[2]]); if (m < d) d = m; } } if (d <= 1500) far.push([d, l]); }
  const close = far.filter((x) => x[0] <= 600), hit = close.length ? close : far;   // nothing within 600 m: look up to 1.5 km
  return hit.length ? hit.sort((a, b) => a[0] - b[0] || b[1].trips - a[1].trips).slice(0, 20).map((x) => x[1]) : null;
}
function listRoutes() { NEAR = nearRoutes(); as('bus', () => $('croute').replaceChildren(...routeGroups(NEAR, Cn == null ? null : boardable().get(IX[Cn].ids[Ck])))); if (Cn != null) $('croute').value = Cn; }
// every stop where a route that was seen can be boarded: stop id -> its patterns, the one with the most trips first
let AT; function boardable() {
  if (!AT) { AT = new Map(); for (const l of IX) for (let i = 0; i < l.ids.length - 1; i++) { const a = AT.get(l.ids[i]); if (!a) AT.set(l.ids[i], [l.n]); else if (!a.includes(l.n)) a.push(l.n); } for (const a of AT.values()) a.sort((x, y) => IX[y].trips - IX[x].trips); }
  return AT;
}
// the stops on the map (from zoom 14): a click on one gets you on there. The stops of the route on show are drawn by drawCatch.
let stopLayer, stopKey;
function drawStops() {
  if (!CP) return;
  const z = catchMap.getZoom(), box = catchMap.getBounds().pad(0.15), key = [Cn, z, box.toBBoxString()].join('|'); if (key === stopKey) return; stopKey = key;
  $('catchhint').hidden = z >= 14; stopLayer?.remove(); stopLayer = null; if (z < 14) return;
  const mine = new Set(IX[Cn].ids); stopLayer = L.layerGroup();
  for (const [id, here] of boardable()) {
    const s = ST[id]; if (!s || mine.has(id) || !box.contains([s[1], s[2]])) continue;
    L.circleMarker([s[1], s[2]], { radius: 5, color: '#2b4a6b', weight: 1.5, fillColor: '#fff', fillOpacity: 1, bubblingMouseEvents: false })
      .on('mouseover', function () { if (!this.getTooltip()) this.bindTooltip(as('bus', () => el('span', { textContent: `${s[0]}: ${here.length} ${here.length === 1 ? 'route' : 'routes'}. Click to get on here.` }))).openTooltip(); })
      .on('click', () => pickStop(id)).addTo(stopLayer);
  }
  stopLayer.addTo(catchMap); stopLayer.eachLayer((l) => l.bringToBack());
}
// a stop picked on the map: the route on show when it stops there, else the route with the most trips there
function pickStop(id) { const here = boardable().get(id); if (!here) return; chosen = 'stop'; const n = here.includes(Cn) ? Cn : here[0]; pickCatch(n, IX[n].ids.indexOf(id), false); }
function catchView() {
  return (catchReady ||= (async () => {
    await Promise.all([index(), places()]);
    catchMap = L.map('catchmap').setView(home(), 12); base(catchMap);
    $('catchmap').classList.add('aim'); catchMap.on('click', (e) => setMe([e.latlng.lat, e.latlng.lng])).on('moveend', drawStops);   // a click on the map (not on a stop): you are there
    if (!IX.length) { $('catchbody').hidden = true; $('catchempty').hidden = false; $('catchempty').textContent = 'Not enough trips seen yet. Each route needs at least 5.'; for (const x of document.querySelectorAll('#catch .filters input, #catch .filters select, #catch .filters button')) x.disabled = true; return; }
    listRoutes();
    // another route: the stop is kept when that route stops there too
    $('croute').onchange = () => { const n = +$('croute').value, k = IX[n].ids.indexOf(IX[Cn].ids[Ck]), same = k >= 0 && k < IX[n].ids.length - 1; if (!same || !chosen) chosen = 'route'; pickCatch(n, same ? k : undefined); };
    $('cstop').onchange = () => { Ck = +$('cstop').value; chosen = 'stop'; drawCatch(true); };
    const box = $('me');
    box.oninput = () => { suggest(box); if (known.has(box.value)) setMe(known.get(box.value), box.value); };
    box.onchange = () => { if (known.has(box.value)) setMe(known.get(box.value), box.value); else box.value = ME ? ME.name : ''; };
    box.onfocus = () => box.select();
    // the browser's own location: asked only when this button is pressed, used in the page only
    $('gps').onclick = () => {
      locate($('gps'), (at) => { gpsNote = ''; setMe(at, 'My location'); }, (why) => { gpsNote = why.replace('set it on the map', 'click the map'); drawCatch(false); });
    };
    setInterval(async () => { if (!document.hidden && !$('trip').hidden && !$('catch').hidden && CP) { const mine2 = CP, r = await liveOf(CP, kindOf(Cn)); if (CP === mine2) { liveC = r; drawCatch(false); } } }, 30000);
    if (!CP) await pickCatch(firstPattern());
  })());
}
// opened from A to B: the place is A, the route and the stop are the first ride
async function openCatch(n, k, place) { open($('t-catch')); await catchView(); chosen = 'stop'; if (place) { ME = { at: place.at, name: place.name }; $('me').value = place.name; listRoutes(); } await pickCatch(n, k); }
const nearStop = () => { let best = 0, d = Infinity; CP.at.forEach((p, i) => { if (p && i < CP.at.length - 1) { const m = metres(ME.at, p); if (m < d) { d = m; best = i; } } }); return best; };
async function pickCatch(n, k, fit = true) {
  $('croute').value = n;
  const F = await file(n); CP = F; Cn = n; liveC = { ok: true, list: [] };
  $('cstop').replaceChildren(...F.stops.slice(0, -1).map((s, i) => el('option', { value: i, textContent: `${i + 1}. ${s[0]}` })));
  Ck = k ?? (ME ? nearStop() : 0); $('cstop').value = Ck;
  drawCatch(fit);
  const r = await liveOf(F, kindOf(n)); if (CP === F) { liveC = r; drawCatch(false); }
}
// a new place. Until you pick a stop or a route yourself, the nearest route and its nearest stop are taken.
// A stop you picked is kept; a route you picked is kept while it has a stop within 1.5 km of the place.
function setMe(at, name) {
  ME = { at, name: name || nearest(at) }; $('me').value = ME.name; NEAR = nearRoutes();
  const keep = chosen === 'stop' || (chosen === 'route' && CP && CP.at.some((p, i) => p && i < CP.at.length - 1 && metres(at, p) <= 1500));
  if (!keep) { chosen = false; if (NEAR && NEAR[0].n !== Cn) return pickCatch(NEAR[0].n); }
  if (CP) { if (chosen !== 'stop') Ck = nearStop(); $('cstop').value = Ck; drawCatch(true); }
}
const drawCatch = (fit) => as(kindOf(Cn), () => drawCatch0(fit));
let listKey;
function drawCatch0(fit) {
  if (!CP) return;
  const lk = [Cn, Ck, ME ? ME.at.join() : ''].join('|'); if (lk !== listKey) { listKey = lk; listRoutes(); }   // the list of routes follows the stop and the place
  const k = Ck, now = Date.now() / 1000, w = slot(now), stop = CP.stops[k][0], c = catchAt(CP.runs, k, w), part = PARTS[Object.keys(DAYPART).indexOf(w)];
  const far = ME && CP.at[k] ? metres(ME.at, CP.at[k]) : null, walk = far == null ? null : walkMin(far), tooFar = far > 20000;
  const live = arrivals(CP.runs, IX[Cn].t, liveC.list, k, now), plan = nextPlanned(timetable(CP.runs, k), now, 2), lean = c ? c.mid * 60 : 0;
  const due = live.length ? live : plan.map((p) => ({ eta: Math.round(p + lean), plan: p }));   // no bus on its way: the timetable, with the lateness typical for this time of day
  const mins = (t) => Math.max(0, Math.round((t - now) / 60)), n = due[0], p = (cls, ...kids) => el('p', { class: cls }, ...kids.filter((x) => x != null));
  const next = !n ? p('answer', el('b', { textContent: `No time is known for the next bus at ${stop}.` }))
    : live.length ? p('answer', el('b', { textContent: `Next bus at ${stop}: expected ${hm(n.eta)}, in ${mins(n.eta)} min. ` }),
      `Timetable ${hm(n.plan)}, forecast ${say(n.late)}${n.chance == null ? '' : `, chance of over 5 min late there ${n.chance}%`}. ${n.away ? `It is ${n.away} ${n.away === 1 ? 'stop' : 'stops'} away now.` : 'This is its next stop.'}${due[1] ? ` The one after: ${hm(due[1].eta)}.` : ''}`)
    : p('answer', el('b', { textContent: `${liveC.ok ? 'No bus of this route is on its way to this stop right now' : 'The live feed is not answering'}. Next in the timetable at ${stop}: ${hm(n.plan)}. ` }),
      c ? `At this time of day the typical bus is ${say(c.mid)} there, so about ${hm(n.eta)}.${due[1] ? ` The one after: about ${hm(due[1].eta)}.` : ''}` : null);
  // the first one you can still make: the walk, and 1 minute spare
  const make = walk == null || tooFar ? null : due.find((x) => x.eta >= now + walk * 60 + 60), spare = make ? Math.floor((make.eta - now) / 60 - walk - 1) : 0, from = ME && /^(Point on the map|My location)/.test(ME.name) ? 'your place' : ME?.name;
  const go = walk == null ? p('soft', gpsNote || 'Say where you are to get the walking time and when to leave.')
    : tooFar ? p('', el('b', { textContent: `You are ${Math.round(far / 1000)} km from this stop in a straight line: too far to walk.${NEAR ? ' The routes close to you are under "Near you" in the list of routes.' : ' No route seen so far has a stop within 1.5 km of your place.'}` }))
    : p('', el('b', { textContent: `Walk from ${from}: ${walk} min (${far >= 1000 ? Math.round(far / 100) / 10 + ' km' : Math.round(far / 10) * 10 + ' m'} in a straight line). ` }),
      make ? `${spare < 1 ? 'Leave now' : spare <= 60 ? `Leave within ${spare} min (by ${hm(make.eta - (walk + 1) * 60)})` : `Leave by ${hm(make.eta - (walk + 1) * 60)}`} to catch the one expected at ${hm(make.eta)}.${make !== due[0] ? ' The one before it comes too soon for this walk.' : ''}` : due.length ? 'The ones listed above come too soon for this walk: take the one after them.' : null);
  const seg = (v, cl) => { if (!v) return null; const i = el('i', { class: cl }); i.style.flex = `${v} 0 0`; return i; };
  const often = !c ? p('soft', 'Too few buses were seen at this stop to say how often it is on time.')
    : el('div', { class: 'often' }, el('div', { class: 'meter3', title: `${c.late}% late, ${c.ok}% on time, ${c.early}% early` }, seg(c.late, 'late'), seg(c.ok, 'ok'), seg(c.early, 'early')),
      p('', el('b', { textContent: `${c.ok}% on time at this stop${c.wide ? '' : ` in ${part}`}. ` }), `${c.late}% came over 5 min late, ${c.early}% over 1 min early, of ${c.n} buses seen${c.wide ? ` over the whole day (fewer than 8 were seen in ${part})` : ''}. 9 in 10 had come by ${signed(c.by)} min against the timetable.`));
  $('catchout').replaceChildren(next, go, often, p('soft', `The timetable is the one seen on the days watched.${c && c.early >= 10 ? ' Be there a little before: an early bus does not wait.' : ''}${ME ? ' Your place is used in your browser only: this site does not receive it.' : ''}`),
    el('button', { class: 'go', type: 'button', textContent: 'This route: late or early at each stop', onclick: () => openTrip([Cn, k]) }));
  // the map: the road of the route, the stop where you get on, you, and the buses of this route that are on the road now
  catchLayer?.remove(); catchLayer = L.layerGroup().addTo(catchMap);
  if (CP.path) { L.polyline(CP.path, { color: '#fff', weight: 7, opacity: 0.9, interactive: false }).addTo(catchLayer); L.polyline(CP.path, { color: GREY, weight: 3, interactive: false }).addTo(catchLayer); }
  CP.at.forEach((q, i) => { if (q && i !== k) { const last = i === CP.at.length - 1, dot = L.circleMarker(q, { radius: 4, color: '#fff', weight: 1, fillColor: GREY, fillOpacity: 1, bubblingMouseEvents: false }).bindTooltip(el('span', { textContent: CP.stops[i][0] + (last ? ': last stop' : ': click to get on here') })).addTo(catchLayer); if (!last) dot.on('click', () => { Ck = i; chosen = 'stop'; $('cstop').value = i; drawCatch(false); }); } });
  for (const v of liveC.list) if (v.k <= k) L.circleMarker(v.at, { radius: 7, color: '#fff', weight: 2, fillColor: v.late > 300 ? TONE.l2[0] : '#2b4a6b', fillOpacity: 1 }).bindTooltip(el('span', { textContent: `A bus of this route: next stop ${CP.stops[v.k][0]}, ${say(v.late / 60)}` })).addTo(catchLayer);
  const pts = [];
  if (CP.at[k]) { pts.push(CP.at[k]); L.circleMarker(CP.at[k], { radius: 8, color: '#2b4a6b', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(el('span', { textContent: `${stop}: you get on here` })).addTo(catchLayer); }
  if (ME) { if (!tooFar) pts.push(ME.at); if (CP.at[k]) L.polyline([ME.at, CP.at[k]], { color: INK, weight: 3, dashArray: '2 7', interactive: false }).addTo(catchLayer); L.marker(ME.at, { icon: pin('<div class="chg">you</div>', '', 40, 0), interactive: false, keyboard: false }).addTo(catchLayer); }
  if (fit && pts.length) catchMap.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 15, animate: false });
  stopKey = null; drawStops();
}
const drawFore = () => as(kindOf(Pn), drawFore0);
function drawFore0() {
  const f = forecast(P.runs, FC.k, FC.late * 60), out = $('foreout'), name = (i) => P.stops[i][0];
  if (!f.length) return out.replaceChildren(el('p', { class: 'empty', textContent: `Too few buses were seen after ${name(FC.k)} to say.` }));
  const t = (T.b > FC.k && f.find((x) => x.m === T.b)) || f.at(-1), th = (x, n) => el('th', { class: n ? 'n' : '', textContent: x });
  out.replaceChildren(
    el('p', { class: 'answer' }, el('b', { textContent: `At ${name(t.m)}: most likely ${say(t.mid)}. ` }), `Chance of more than 5 minutes late there: ${t.late}%. 6 of 10 buses like this ended between ${signed(t.lo)} and ${signed(t.hi)} min.`),
    el('p', { class: 'soft', textContent: (t.like ? `From the ${t.n} buses that were about as late at ${name(FC.k)} (within 2 minutes of ${say(FC.late)}).` : `Fewer than 8 buses were about as late at ${name(FC.k)}, so this uses all ${t.n} buses seen there.`) + ' Each one adds what it won or lost after that stop to the lateness now.' + (t.n < 10 ? ' Few buses: a first guess.' : '') }),
    el('div', { class: 'scroll' }, el('table', { class: 'fc' }, el('thead', {}, el('tr', {}, th('Stop'), th('Most likely', 1), th('6 of 10 buses', 1), th('Chance of over 5 min late'), th('Buses used', 1))),
      el('tbody', {}, ...f.map((x) => { const bar = el('i'); bar.style.width = x.late + '%'; const tr = el('tr', {}, el('td', { textContent: `${x.m + 1}. ${name(x.m)}` }), el('td', { class: 'n', textContent: say(x.mid) }), el('td', { class: 'n', textContent: `${signed(x.lo)} to ${signed(x.hi)}` }), el('td', {}, el('div', { class: 'pc' }, el('div', { class: 'meter' }, bar), el('span', { textContent: x.late + '%' }))), el('td', { class: 'n', textContent: x.n })); if (x === t) tr.className = 'on'; return tr; })))));
}

// ---- the view: which kind of vehicle, and for buses which area. A change loads the page again with ?show=ID, so every tab starts clean.
const OF = { brisbane: 'Brisbane\'s', ipswich: 'Ipswich\'s', logan: 'Logan\'s', redlands: 'Redlands\'', 'moreton-bay': 'Moreton Bay\'s', 'gold-coast': 'the Gold Coast\'s', 'sunshine-coast': 'the Sunshine Coast\'s', all: 'South East Queensland\'s' };
let markScope = () => {};
function scopeBar(R) {
  const names = Object.fromEntries(R.areas.map(([id, name]) => [id, name])), kinds = [...new Set(R.scopes.map((s) => s.mode))], of = (m) => R.scopes.filter((s) => s.mode === m), first = (m) => of(m)[0].id;
  const early = (id) => read(`data/scope/${id}.json`);   // the mouse is on the button: the numbers are on their way before the click
  const btns = kinds.map((m) => el('button', { type: 'button', textContent: VOC[m].label, onclick: () => m === shownKind || show(first(m)), onpointerenter: () => early(first(m)), onfocus: () => early(first(m)) }));
  const seg = el('div', { class: 'seg slide', role: 'group', 'aria-label': 'Kind of vehicle' }, el('i', { class: 'thumb', 'aria-hidden': 'true' }), ...btns); seg.style.setProperty('--n', kinds.length);
  const split = kinds.find((m) => of(m).length > 1), pickArea = split ? el('select', { id: 'sarea', 'aria-label': 'Area', onchange: () => show(pickArea.value) }, ...of(split).map((s) => el('option', { value: s.id, textContent: s.area === 'all' ? 'All areas' : names[s.area] }))) : null;
  const areaBox = pickArea ? el('label', { class: 'inline' }, el('span', { textContent: 'Area' }), pickArea) : null;
  let shownKind;
  // the kinds without areas keep the room of the area list, so the buttons stay where they are
  markScope = (id) => { shownKind = R.scopes.find((s) => s.id === id).mode; btns.forEach((b, i) => b.setAttribute('aria-pressed', kinds[i] === shownKind)); seg.style.setProperty('--k', kinds.indexOf(shownKind)); if (pickArea) { areaBox.classList.toggle('off', shownKind !== split); if (shownKind === split) pickArea.value = id; } };
  $('scope').replaceChildren(...[seg, areaBox].filter(Boolean));
}
// the fixed texts of the page (index.html) are written for Brisbane's buses: kept as written, and said again for each view on show. "Your trip" says its own words
const FIXED = [];
for (const part of [document.querySelector('nav'), document.querySelector('main')]) {
  const w = document.createTreeWalker(part, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('#trip') || !n.nodeValue.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n; (n = w.nextNode());) { const node = n; FIXED.push([node.nodeValue, (t) => { node.nodeValue = t; }]); }
  for (const e of part.querySelectorAll('[title], [placeholder], [aria-label]')) if (!e.closest('#trip')) for (const a of SAY) if (e.hasAttribute(a)) FIXED.push([e.getAttribute(a), (t) => e.setAttribute(a, t)]);
}
function retell() {
  const head = `Where are ${OF[D.area]} ${V.many} delayed?`;
  for (const [raw, say] of FIXED) say(words(raw));
  document.title = head; document.querySelector('h1').textContent = head; $('ovq').textContent = `How are ${OF[D.area]} ${V.many} running?`;
}

// ---- 4. how it works
function how() {
  const Q = D.promise, b = D.bunch, s = D.silent;
  const items = [
    ['What does the overview count?', `Everything on it is a share, a rate or a middle value, so no number grows just because more hours were collected. A trip is judged at the last stop where its bus was seen: late is more than 5 minutes behind, early is more than 1 minute ahead. An hour of the day is drawn only when at least ${FEW} trips were seen in it. The blocks at the bottom are the top 5 of "Routes and roads".${D.weeks ? ' "The week before" puts each of the last 7 finished days next to the same weekday 7 days earlier. A weekday is left out when the feed was not read for at least 90% of 5 am to 11 pm on both days.' : ''}`, 'ov'],
    ['How are routes ranked?', `By the share of a route's trips that ended more than 5 minutes late, at the last stop where each bus was seen. A share does not grow as more data comes in, and a busy route does not rank higher just because it has more buses. The bar splits the trips of a route in 3: late (more than 5 minutes behind), on time, and early (more than 1 minute ahead). "The typical bus" is the middle trip, so a route can have an early typical bus and still many late trips: its trips then fall in 2 groups, often by time of day. Routes with fewer than 20 trips seen are not ranked, but any route can be looked up. "What it looks like" comes from the stop pattern of that route with the most buses: late by the same amount each time points to the timetable, late only on some trips points to ${D.mode === 'bus' ? 'traffic' : 'a cause that changes from trip to trip'}.`, 'find'],
    ['How does A to B work with a change?', 'The page takes every route that passes a stop near A and every route that reaches a stop near B, of any kind (bus, train, ferry, tram), and looks for a place where the 2 meet: the same stop, or 2 stops at most 250 m apart. Then it follows each real run of the first route to that place and looks which one really came next there, after the walk and at least 1 minute. So the wait is measured, not read from the timetable. Where several routes run between the same 2 stops, any of them counts, because you take the one that comes first. A way with a change is shown only when it is at most 15 minutes slower than the best direct one. Only 1 change is looked for.', 'trip'],
    ['How is a late one forecast?', 'Take a bus that is, say, 4 minutes late at one stop. The page looks up the buses of the same route that were about as late at that stop (within 2 minutes) and what each of them won or lost by every later stop. The middle of those is the most likely lateness; the share that ended more than 5 minutes late is the chance. When fewer than 8 buses were about as late, all buses seen at that stop are used. It knows nothing about today: no accident, no rain, no event. The same is done for a train, ferry or tram.', 'trip'],
    ['What is lost time?', (D.mode === 'bus' ? 'The time a bus needs between 2 stops, minus the time the same piece of road takes when it runs well (the fastest 15% of buses seen there). Time that an early bus spends waiting is taken out.'
      : 'For a train, ferry or tram the feed gives 2 times at each stop: when it came in and when it left. So lost time has 2 parts. Standing: how long it stood at the first stop of the piece, minus what is usual there (the shortest 15% seen), and never more than how late it left. A bus that comes in early and waits for its time loses nothing. Moving: what it lost between leaving one stop and reaching the next, against a good run (the best 15% seen there). The card of a piece shows both parts.') + ' A bus is held up on a piece of road when it loses 1 minute or more there. By road, the map shows how many buses are held up there per hour, all routes together: the 40 worst pieces that at least 20 buses were seen on. By bus route, it shows the time a typical bus of that route loses on each piece (the middle bus: half lose less, half lose more), for the pieces where at least 5 of its buses were seen. One is a rate and the other a middle value, so neither grows as more data comes in.', 'find'],
    ['Why are several routes put on one piece of road?', `A piece of road is the road between 2 stops that follow each other. Every route that runs between those 2 stops is on it, because ${D.mode === 'bus' ? 'they all sit in the same traffic' : 'they all share it'}. Express buses skip stops, so their stop pairs are longer: pairs that lie on the same road in the same direction are joined to one piece. Choose "By bus route" to see all the pieces of road a route runs on, and on each piece all the routes that share it.`, 'find'],
    ['How does it tell the road from one route?', 'A route counts as slowed down on a piece of road when its buses lose 30 seconds or more there on average. If most routes that pass are slowed down at the same place, the road is the likely reason. If only one is, look at that route first. The data shows signs, not proof.', 'find'],
    ['What does the fix assume?', 'A fix that removes all of the lost time makes every bus run that piece as well as a good run does. The minutes saved are then taken off the same bus at its later stops, and we count how many of its late arrivals (more than 5 minutes behind) would have been on time. It assumes nothing else changes. A real road project needs more than this.', 'find'],
    ['How does A to B choose?', 'It looks for stops within 600 metres of each place (then 1 km, then 1.5 km if nothing joins them): bus stops, train and tram stations, ferry terminals. It keeps every route that passes a stop near A and later a stop near B. Walking is counted at 4.8 km/h on a path 1.3 times the straight line. "Usually" is the walk to the stop, the middle ride time and the walk at the other end. "Allow" uses the ride time that was enough 9 times out of 10. The ride time starts at the planned departure, so a late arrival at your stop costs its wait too. "Use my location" puts A where you are; your place stays in your browser. With "Arrive by", every departure seen at your first stop is checked against the journeys seen within an hour of it: the share that would have got you there in time. The page gives the latest departure that was in time at least 9 times out of 10, and up to 2 later ones with their share.', 'trip'],
    ['How is "Catch a ride" worked out?', 'It works for any route: bus, train, ferry or tram. From zoom level 14 the map shows every stop where a route that was seen can be boarded: click one to get on there. The route on show is kept when it stops there, else the route with the most trips at that stop is taken; the other routes of the stop are listed first ("At this stop"). To say where you are, click the map next to the stops, type a place or use your location: the routes with a stop within 600 m of you (1.5 km when there is none) are listed under "Near you". Until you pick a stop or a route yourself, the nearest route and stop are taken. A stop you picked is kept; a route you picked is kept while it has a stop within 1.5 km of you. Your place is used in your browser only. On time means not more than 5 minutes late and not more than 1 minute early, counted over the runs seen at that stop at this time of day (over the whole day when fewer than 8 were seen then). The expected time comes from a vehicle that is on its way now, asked again every 30 seconds: the time Translink gives for its next stop, then the timetable from there to your stop, then what earlier runs that were about as late won or lost on that stretch. When none is on its way, the next time in the timetable is shown with the lateness that is typical for this time of day. The timetable is read from the days that were watched, so a day with another timetable can differ. Walking is counted at 4.8 km/h on a path 1.3 times the straight line, with 1 minute spare.', 'trip'],
    ['How is "Late or early at each stop" worked out?', 'At each stop: the time the bus came, minus the time in the timetable. Plus means late, minus means early. "Late" on this page means more than 5 minutes behind. The chart reads from left to right, one bar per stop, and minutes late go up. The bars are steps: each one starts where the last one ended. A red bar is time lost on the way to that stop, a blue bar is time won back, and the black line on each bar is how late the bus is at that stop. "The typical bus" is the middle bus of all buses seen at each stop, over the whole day or at one time of day. At the first stop an early bus counts as on time, because it waits there. Buses of one route that take another road are kept as a separate choice. It reads the same for a train, ferry or tram.', 'trip'],
    ['What does this view cover?', `Each kind of vehicle is shown on its own, because lost time is measured in a different way for each. ${D.mode === 'bus' ? `Buses can be narrowed to an area. The areas are rough: Brisbane is everything within ${D.inner / 1000} km of the city centre, and further out a place belongs to the nearest of ${D.areas.slice(1).map((a) => a[1]).join(', ')}. A route belongs to the area where most of its stops are; a piece of road to the area it starts in. ` : 'This kind runs in a few places only, so it is not split by area.'} Each kind is counted from the hour it was first watched. "Your trip" is not tied to a view: it uses every kind of vehicle and every area.`, 'ov'],
    ['How often is the data read, and what does that lose?', D.gap >= 120
      ? `Translink's live feed is read about every ${Math.round(D.gap / 60)} minutes by a scheduled job, which can start late or miss a turn. The feed drops a stop about a minute after the bus has passed it. So most stop times here are the feed's last forecast, made up to ${Math.round(D.gap / 60)} minutes before the bus got there, not a measured arrival: ${D.fore}% of the stop times of the latest day. A stop is left out when its bus or its trip disappears from the feed before that time, and a trip that starts and ends between 2 readings is not seen at all. Numbers in minutes (late trips, late at a stop) depend on this less than numbers in seconds (time lost on one piece of road, 2 buses in a pair).`
      : 'The live feed is read every 30 seconds while the collector runs. A stop leaves the feed just after the bus has passed it, so the last time seen is very close to the real arrival.', 'all'],
    ['What is missing?', 'How many people were on each bus. Every bus counts the same here, full or empty. Days with rain, events or school holidays can look different.', 'all'],
    ['Can the arrival times shown by Translink be trusted?', Q.n >= 500 ? `${D.gap >= 120 ? 'Between 5 and 10' : 'About 10'} minutes ahead, ${Q.within2}% of the promised times were right within 2 minutes. ${Q.later}% of buses came later than that, ${Q.sooner}% sooner. Based on ${fmt(Q.n)} stops.` : 'Not enough data yet.', 'ov'],
    ['Do buses come in pairs?', b.pairs ? `${fmt(b.pairs)} times, 2 buses of one route that were planned at least 5 minutes apart came less than 2 minutes apart.${b.routes[0][2] > 1 ? ` Most often route ${b.routes[0][0]}.` : ''}` : 'None seen yet.', 'ov'],
    ['Are there trips with no bus?', s.trips >= 100 ? `${fmt(s.none)} of ${fmt(s.trips)} trips never sent a position. Some of those buses may have run with a broken sender, so this is not a count of missing buses.` : 'Not enough data yet.', 'ov']
  ];
  const pair = ([q, a, g]) => [el('dt', { textContent: q, 'data-g': g }), el('dd', { textContent: a, 'data-g': g })];
  $('howout').replaceChildren(el('dl', {}, ...items.flatMap((x) => (x[2] === 'trip' ? as('bus', () => pair(x)) : pair(x)))));   // the "Your trip" answers are written for every kind
  howFor();
}

// ---- one view after another, without loading the page again
const load = async (id) => { const [R, s] = await Promise.all([read('data/report.json'), read(`data/scope/${id}.json`)]); return { ...R, ...s }; };
function draw() {
  speak(D.mode); retell();
  const span = D.dayCount ? `${D.dayCount} ${D.kind}${D.dayCount > 1 ? 's' : ''}${D.today ? ' and today so far' : ''}` : `${D.hours} hours of data`;
  $('basis').textContent = D.trips ? `${fmt(D.trips)} ${V.one} ${D.trips === 1 ? 'trip' : 'trips'}, ${fmt(D.visits)} ${D.visits === 1 ? V.stop : V.stops}, ${span} up to ${clock(D.last)}.${D.gap >= 120 ? ` Read about every ${Math.round(D.gap / 60)} min.` : ''}` : `No ${V.many} seen yet.`;
  overview(); routesTab(); how();
}
const bars = () => [...document.querySelectorAll('#ovout .hours .col i')];
function turnTo(next) {
  const was = bars().map((b) => b.getBoundingClientRect().height), folds = [...document.querySelectorAll('#ovout details')].map((d) => d.open);
  D = next; routeSel = lastRoute = ''; picked = null; showAll = false; if (IX) narrow();
  for (const p of D.places) if (!known.has(p.id)) known.set(p.id, p.at);
  draw();
  document.querySelectorAll('#ovout details').forEach((d, i) => { d.open = !!folds[i]; });
  if (group === 'find' && !$('fix').hidden) fix();
  if (map && $('showbuses').checked) buses(); else if (LIVE && Date.now() - LIVE.at < 90000) tally(LIVE.l); else now();
  // each hour bar grows or shrinks from the height it had
  if (!calm) bars().forEach((b, i) => { const h = b.getBoundingClientRect().height; if (h && was.length) b.animate([{ transform: `scaleY(${(was[i] || 0) / h})` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.7,.2,1)' }); });
}
let asked = 0;
async function show(id, keep = true) {
  const me = ++asked, root = document.documentElement, main = document.querySelector('main'); markScope(id);   // the button answers at once; the last click counts
  const slow = setTimeout(() => { if (me === asked) main.classList.add('wait'); }, 150);
  try {
    const next = await load(id); if (me !== asked) return;
    if (keep) history.pushState(null, '', `?show=${id}${location.hash}`);
    main.classList.remove('wait');
    if (calm || !document.startViewTransition) return turnTo(next);
    root.classList.add('turning');   // the header text and the page below it fade from the old view to the new one; the buttons stay as they are
    const t = document.startViewTransition(() => turnTo(next)); t.ready.catch(() => {}); t.finished.catch(() => {}).then(() => { if (me === asked) root.classList.remove('turning'); });
    await t.updateCallbackDone;
  } catch (e) { console.error(e); if (me === asked) { markScope(D.id); $('basis').textContent = 'These numbers could not be loaded. Please try again.'; } }
  finally { clearTimeout(slow); if (me === asked) main.classList.remove('wait'); }
}
const wanted = (R) => { const id = new URLSearchParams(location.search).get('show'); return (R.scopes.find((s) => s.id === id) || R.scopes[0]).id; };
function openHash() {
  const [h, ...arg] = location.hash.replace(/^#\/?/, '').split(':'), t = leaves.find((x) => x.getAttribute('aria-controls') === h) || (tops.some((x) => x.dataset.g === h) ? firstOf(h) : null);
  if (t) open(t); else if (h === 'how') $('how').open = true;
  if (h === 'life' && arg[0]) openTrip(arg.map((x) => (/^\d+$/.test(x) ? +x : undefined)));   // a pattern asked for by a link from another view
  return t;
}

try {
  const R = await read('data/report.json');
  D = await load(wanted(R));
  scopeBar(R); markScope(D.id); draw(); openHash(); scrollTo(0, 0);
  addEventListener('popstate', async () => { const id = wanted(R); if (id !== D.id) await show(id, false); else markScope(id); if (!openHash() && !location.hash) open($('t-ov')); });   // the back button of the browser
  // the small files (train, ferry, tram) are fetched once the page is quiet
  setTimeout(() => { if (!navigator.connection?.saveData) for (const m of new Set(R.scopes.map((s) => s.mode))) if (m !== 'bus') read(`data/scope/${R.scopes.find((s) => s.mode === m).id}.json`); }, 1200);
} catch (e) { console.error(e); $('basis').textContent = 'The saved data could not be loaded. Please try again.'; }
now();
setInterval(() => document.hidden || $('showbuses').checked || now(), 60000);
