// Unreel admin page. Talks only to /api/admin. All data is shown with textContent (never as HTML).
const $ = s => document.querySelector(s);
const fmt = n => Number(n || 0).toLocaleString('en-US');
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SVG = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const NICE = {
  '$direct': 'Typed / saved link', Desktop: 'Computer', Mobile: 'Phone', Tablet: 'Tablet',
  upload: 'Upload', youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram',
  shots: 'Single images', sheets: 'Sheets', both: 'Both', none: 'No transcript',
};
const nice = v => NICE[v] || v || 'Unknown';
let last = null, RANGE = localStorage.getItem('unreel_admin_range') || '30d', METRIC = 'visitors', CTYPE = 'line';
const RANGE_LABEL = { today: 'today', yesterday: 'yesterday', '7d': 'the last 7 days', '30d': 'the last 30 days', '90d': 'the last 90 days', year: 'the last year', all: 'all time' };
const TZ = 'America/Monterrey';

// ---------- auth ----------
async function api(a, opts) {
  const r = await fetch('/api/admin?a=' + a, { credentials: 'same-origin', cache: 'no-store', ...opts });
  let j = {}; try { j = await r.json(); } catch (_) {}
  return { status: r.status, j };
}
function show(which) {
  $('#login').classList.toggle('hidden', which !== 'login');
  $('#dash').classList.toggle('hidden', which !== 'dash');
  ['#logout', '#refresh', '#live'].forEach(s => $(s).classList.toggle('hidden', which !== 'dash'));
  if (which !== 'dash') $('#updated').textContent = '';
  if (which === 'login') setTimeout(() => $('#pw').focus(), 30);
}
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'Checking…'; $('#loginErr').textContent = '';
  const { status, j } = await api('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
  if (status === 200) { try { localStorage.setItem('unreel_me', '1'); localStorage.setItem('va-disable', 'true'); } catch (_) {} }   // you: hide your own visits from the stats
  btn.disabled = false; btn.textContent = 'Sign in';
  if (status === 200) { $('#pw').value = ''; load(); }
  else { $('#loginErr').textContent = j.error || 'Could not sign in.'; if (status === 429) { btn.disabled = true; $('#pw').disabled = true; } }
});
$('#logout').addEventListener('click', async () => { await api('logout', { method: 'POST' }); last = null; show('login'); });
$('#refresh').addEventListener('click', () => load());

let seq = 0;
async function load() {
  const my = ++seq;
  $('#updated').textContent = 'Loading…'; $('#dash').classList.add('loading');
  const { status, j } = await api('stats&r=' + encodeURIComponent(RANGE));
  if (my !== seq) return;
  $('#dash').classList.remove('loading');
  if (status === 401) return show('login');
  if (status !== 200) { show('login'); $('#loginErr').textContent = j.error || 'Something went wrong.'; return; }
  last = j; show('dash'); render(j);
  $('#updated').textContent = 'Updated ' + new Date(j.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
setInterval(() => { if (last && !document.hidden) load(); }, 5 * 60e3);

// ---------- controls ----------
function segment(id, attr, val, onPick) {
  const box = $('#' + id);
  box.querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', b.dataset[attr] === val);
    b.addEventListener('click', () => { box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); onPick(b.dataset[attr]); });
  });
}
segment('range', 'r', RANGE, v => { RANGE = v; localStorage.setItem('unreel_admin_range', v); load(); });
segment('metric', 'm', METRIC, v => { METRIC = v; if (last) drawMain(last); });
segment('ctype', 'c', CTYPE, v => { CTYPE = v; if (last) drawMain(last); });

document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  const t = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b ? 'true' : 'false'));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== t));
  history.replaceState(null, '', '#' + t);
  if (last) render(last);
}));
const startTab = location.hash.slice(1);
if (startTab) { const b = document.querySelector(`.tabs button[data-tab="${CSS.escape(startTab)}"]`); if (b) b.click(); }
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => last && render(last), 150); });

// ---------- drawing ----------
function bars(id, items, total, empty) {
  const box = $('#' + id); box.replaceChildren();
  if (items == null) return box.append(el('p', 'empty', 'Did not load.'));
  if (!items.length) return box.append(el('p', 'empty', empty || 'Nothing yet.'));
  const max = Math.max(1, ...items.map(i => +i.value || 0));
  for (const it of items) {
    const row = el('div', 'row');
    const n = el('span', 'n', it.text ?? fmt(it.value));
    if (total) n.append(el('span', 'pct', pct(it.value, total)));
    row.append(el('span', '', it.label), n);
    if (!it.noBar) {
      const tr = el('div', 'track'), f = el('div', 'fill');
      f.style.width = (100 * (+it.value || 0) / max) + '%';
      if (it.color) f.style.background = it.color;
      tr.append(f); row.append(tr);
    }
    box.append(row);
  }
}
function breakdown(id, rows, col = 'n', empty) {
  if (!rows) return bars(id, null);
  const total = rows.reduce((s, r) => s + (+r[col] || 0), 0);
  bars(id, rows.map(r => ({ label: nice(r.name), value: +r[col] || 0 })), total, empty);
}
function columns(id, pts, series, opts) {
  const box = $('#' + id); box.replaceChildren();
  if (!pts) return box.append(el('p', 'empty', 'Did not load.'));
  const W = box.clientWidth || 600, H = opts.h, m = { t: 10, r: 18, b: 22, l: 28 };
  const max = Math.max(3, ...pts.flatMap(p => series.map(s => p[s])));
  const step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
  const y = v => H - m.b - (H - m.t - m.b) * v / top;
  const bw = (W - m.l - m.r) / pts.length, gap = bw * 0.22, w = (bw - gap) / series.length;
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': opts.label });
  for (const v of [0, top / 2, top]) {
    svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: '#1c1c1c' }));
    const t = sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = Math.round(v); svg.append(t);
  }
  pts.forEach((p, i) => {
    series.forEach((s, k) => {
      const h = y(0) - y(p[s]);
      svg.append(sv('rect', { x: m.l + i * bw + gap / 2 + k * w, y: y(p[s]), width: Math.max(1, w), height: Math.max(0, h), rx: 1.5, fill: k ? 'var(--c1)' : 'var(--c0)' }));
    });
    if (opts.tick(p, i)) { const t = sv('text', { x: m.l + i * bw + bw / 2, y: H - 6, 'text-anchor': 'middle' }); t.textContent = opts.tick(p, i); svg.append(t); }
  });
  const tip = el('div', 'tip hidden');
  const hit = sv('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' });
  hit.addEventListener('pointermove', e => {
    const r = box.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width;
    const i = Math.max(0, Math.min(pts.length - 1, Math.floor((x - m.l) / bw)));
    tip.replaceChildren(...opts.tip(pts[i]).map(([k, v]) => { const d = el('div'); if (k) d.append(el('span', '', k + ' ')); d.append(v); return d; }));
    tip.classList.remove('hidden');
    tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, e.clientX - r.left - tip.offsetWidth / 2)) + 'px'; tip.style.top = '0px';
  });
  hit.addEventListener('pointerleave', () => tip.classList.add('hidden'));
  svg.append(hit); box.append(svg, tip);
}


function line(id, pts, key, opts) {
  const box = $('#' + id); box.replaceChildren();
  if (!pts) return box.append(el('p', 'empty', 'Did not load.'));
  const W = box.clientWidth || 600, H = opts.h, m = { t: 12, r: 18, b: 22, l: 32 };
  const max = Math.max(3, ...pts.map(p => p[key]));
  const step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
  const x = i => m.l + (pts.length < 2 ? (W - m.l - m.r) / 2 : i * (W - m.l - m.r) / (pts.length - 1));
  const y = v => H - m.b - (H - m.t - m.b) * v / top;
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': opts.label });
  const defs = sv('defs', {}), g = sv('linearGradient', { id: 'ga', x1: 0, x2: 0, y1: 0, y2: 1 });
  g.append(sv('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '.22' }), sv('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }));
  defs.append(g); svg.append(defs);
  for (const v of [0, top / 2, top]) {
    svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: '#1c1c1c' }));
    const t = sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = Math.round(v); svg.append(t);
  }
  const d = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p[key]).toFixed(1)).join(' ');
  svg.append(sv('path', { d: d + ` L${x(pts.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z`, fill: 'url(#ga)' }));
  svg.append(sv('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  pts.forEach((p, i) => { if (opts.tick(p, i)) { const t = sv('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' }); t.textContent = opts.tick(p, i); svg.append(t); } });
  const dot = sv('circle', { r: 4.5, fill: '#000', stroke: '#fff', 'stroke-width': 2, visibility: 'hidden' });
  const vline = sv('line', { y1: m.t, y2: H - m.b, stroke: '#333', visibility: 'hidden' });
  svg.append(vline, dot);
  const tip = el('div', 'tip hidden');
  const hit = sv('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' });
  hit.addEventListener('pointermove', e => {
    const r = box.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
    const i = pts.length < 2 ? 0 : Math.max(0, Math.min(pts.length - 1, Math.round((px - m.l) / ((W - m.l - m.r) / (pts.length - 1)))));
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(pts[i][key])); dot.setAttribute('visibility', 'visible');
    vline.setAttribute('x1', x(i)); vline.setAttribute('x2', x(i)); vline.setAttribute('visibility', 'visible');
    tip.replaceChildren(...opts.tip(pts[i]).map(([k, v]) => { const dd = el('div'); if (k) dd.append(el('span', '', k + ' ')); dd.append(v); return dd; }));
    tip.classList.remove('hidden');
    tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, x(i) * r.width / W - tip.offsetWidth / 2)) + 'px'; tip.style.top = '0px';
  });
  hit.addEventListener('pointerleave', () => { tip.classList.add('hidden'); dot.setAttribute('visibility', 'hidden'); vline.setAttribute('visibility', 'hidden'); });
  svg.append(hit); box.append(svg, tip);
}
function donut(id, rows) {
  const box = $('#' + id); box.replaceChildren();
  if (!rows) return box.append(el('p', 'empty', 'Did not load.'));
  if (!rows.length) return box.append(el('p', 'empty', 'No visitors yet.'));
  const total = rows.reduce((s, r) => s + (+r.n || 0), 0) || 1, shades = ['#fff', '#a3a3a3', '#5f5f5f', '#3a3a3a', '#262626'];
  const svg = sv('svg', { viewBox: '0 0 42 42', role: 'img', 'aria-label': 'Devices' });
  let off = 25;
  rows.forEach((r, i) => {
    const p = 100 * (+r.n || 0) / total;
    svg.append(sv('circle', { cx: 21, cy: 21, r: 15.915, fill: 'transparent', stroke: shades[i % shades.length], 'stroke-width': 6, 'stroke-dasharray': `${p} ${100 - p}`, 'stroke-dashoffset': off }));
    off -= p;
  });
  const list = el('div', 'bars');
  rows.forEach((r, i) => { const row = el('div', 'row'); const lab = el('span', ''); const sw = el('i', 'sw'); sw.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:7px;background:${shades[i % shades.length]}`; lab.append(sw, nice(r.name)); const n = el('span', 'n', fmt(r.n)); n.append(el('span', 'pct', pct(r.n, total))); row.append(lab, n); list.append(row); });
  box.append(svg, list);
}
function placeBars(id, rows, empty) {   // countries / cities with a code pill
  if (!rows) return bars(id, null);
  const total = rows.reduce((s, r) => s + (+r.n || 0), 0);
  bars(id, rows.map(r => ({ label: r.name, value: +r.n || 0, cc: r.cc })), total, empty);
  $('#' + id).querySelectorAll('.row').forEach((row, i) => { const cc = rows[i] && rows[i].cc; if (cc && /^[A-Z]{2}$/.test(cc)) row.firstChild.prepend(el('span', 'cc', cc)); });
}
function heat(id, rows) {
  const box = $('#' + id); box.replaceChildren();
  if (!rows) return box.append(el('p', 'empty', 'Did not load.'));
  const by = new Map(rows.map(r => [r.dow + ':' + r.hour, +r.n])), max = Math.max(1, ...rows.map(r => +r.n));
  const t = el('table'), th = t.createTHead().insertRow(); th.append(el('th'));
  for (let h = 0; h < 24; h++) th.append(el('th', '', h % 3 === 0 ? String(h) : ''));
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], body = t.createTBody();
  for (let d = 1; d <= 7; d++) {
    const tr = body.insertRow(); tr.append(el('th', '', names[d - 1]));
    for (let h = 0; h < 24; h++) {
      const v = by.get(d + ':' + h) || 0, c = tr.insertCell();
      if (v) c.style.background = `rgba(255,255,255,${(0.12 + 0.88 * v / max).toFixed(2)})`;
      c.title = `${names[d - 1]} ${h}:00 · ${v} visitor${v === 1 ? '' : 's'}`;
    }
  }
  box.append(t);
}

// ---------- time helpers ----------
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
function fillSeries(d) {
  const rows = d.series; if (!rows) return null;
  const by = new Map(rows.map(r => [r.t, r])), pts = [], B = last.bucket;
  const mk = (key, label, long) => { const r = by.get(key) || {}; pts.push({ key, label, long, visitors: +r.visitors || 0, views: +r.views || 0, unreels: +r.unreels || 0, downloads: +r.downloads || 0 }); };
  const md = dt => dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (B === 'hour') {
    const base = new Date((RANGE === 'yesterday' ? new Date(new Date(todayKey() + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10) : todayKey()) + 'T00:00:00Z');
    const nowH = +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(new Date()) % 24;
    const lastH = RANGE === 'today' ? nowH : 23, day = base.toISOString().slice(0, 10);
    const ap = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
    for (let h = 0; h <= lastH; h++) mk(`${day} ${String(h).padStart(2, '0')}:00`, ap(h), ap(h) + '–' + ap((h + 1) % 24));
  } else if (B === 'day') {
    const n = { '7d': 7, '30d': 30, '90d': 90 }[RANGE] || 30, end = new Date(todayKey() + 'T12:00:00Z');
    for (let i = n - 1; i >= 0; i--) { const dt = new Date(end - i * 864e5); mk(dt.toISOString().slice(0, 10), md(dt), dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })); }
  } else {
    const end = new Date(todayKey() + 'T12:00:00Z'), dow = (end.getUTCDay() + 6) % 7, mon = new Date(end - dow * 864e5);
    let start = RANGE === 'year' ? new Date(mon - 52 * 7 * 864e5) : (rows.length ? new Date(rows[0].t + 'T12:00:00Z') : mon);
    for (let dt = start; dt <= mon; dt = new Date(+dt + 7 * 864e5)) mk(dt.toISOString().slice(0, 10), md(dt), 'Week of ' + md(dt));
  }
  return pts;
}
const METRIC_NAME = { visitors: 'Visitors', views: 'Page views', unreels: 'Unreels', downloads: 'Downloads' };
function drawMain(j) {
  const pts = fillSeries(j.data);
  const unit = { hour: 'hour', day: 'day', week: 'week' }[j.bucket];
  $('#mainTitle').textContent = `${METRIC_NAME[METRIC]} per ${unit}`;
  const wBox = ($('#main').clientWidth || 600), every = pts ? Math.max(1, Math.ceil(pts.length / Math.max(4, Math.floor(wBox / 70)))) : 1;
  const opts = { h: 240, label: METRIC_NAME[METRIC] + ' over time',
    tick: (p, i) => ((pts.length - 1 - i) % every === 0 ? p.label : ''),
    tip: p => [['', p.long], ['Visitors', fmt(p.visitors)], ['Page views', fmt(p.views)], ['Unreels', fmt(p.unreels)], ['Downloads', fmt(p.downloads)]] };
  if (CTYPE === 'line') line('main', pts, METRIC, opts); else columns('main', pts, [METRIC], opts);
}

// ---------- render ----------
function delta(cur, prev) {
  const box = el('div', 'delta');
  if (prev == null) { box.textContent = RANGE === 'all' ? 'Since tracking started' : '—'; return box; }
  cur = +cur || 0; prev = +prev || 0;
  if (!prev && !cur) { box.textContent = 'Same as before'; return box; }
  if (!prev) { box.append(el('b', 'up', 'New'), ' vs before'); return box; }
  const p = Math.round(100 * (cur - prev) / prev);
  box.append(el('b', p > 0 ? 'up' : p < 0 ? 'down' : '', (p > 0 ? '▲ +' : p < 0 ? '▼ ' : '') + p + '%'), ' vs before (' + fmt(prev) + ')');
  return box;
}
function tiles(id, list) {
  const box = $('#' + id); box.replaceChildren();
  for (const t of list) { const d = el('div', 'tile'); d.append(el('div', 'lbl', t.label), el('div', 'big', t.value), t.sub instanceof Node ? t.sub : el('div', 'sub', t.sub || '')); box.append(d); }
}
const secs = v => v == null || isNaN(v) ? '—' : v < 60 ? Math.round(v) + 's' : Math.floor(v / 60) + 'm ' + String(Math.round(v % 60)).padStart(2, '0') + 's';

function render(j) {
  const d = j.data, t = (d.totals && d.totals[0]) || {}, p = d.prev && d.prev[0], s = (d.sessions && d.sessions[0]) || {};
  const P = k => p ? p[k] : null;
  $('#liveN').textContent = d.live && d.live[0] ? fmt(d.live[0].n) : '0';
  $('#rangeNote').textContent = 'Showing ' + RANGE_LABEL[RANGE];

  const lede = $('#lede'); lede.replaceChildren();
  const b = v => el('b', '', fmt(v));
  lede.append(RANGE_LABEL[RANGE][0].toUpperCase() + RANGE_LABEL[RANGE].slice(1) + ': ', b(t.visitors), t.visitors === 1 ? ' visitor from ' : ' visitors from ', b(t.countries), t.countries === 1 ? ' country, Unreel ran ' : ' countries, Unreel ran ', b(t.started), t.started === 1 ? ' time and ' : ' times and ', b(t.downloads), t.downloads === 1 ? ' folder was downloaded' : ' folders were downloaded', t.visitors ? ' (' + pct(t.downloads, t.visitors) + ' of visitors).' : '.');

  tiles('tiles', [
    { label: 'Visitors', value: fmt(t.visitors), sub: delta(t.visitors, P('visitors')) },
    { label: 'Page views', value: fmt(t.views), sub: delta(t.views, P('views')) },
    { label: 'Unreels', value: fmt(t.started), sub: delta(t.started, P('started')) },
    { label: 'Downloads', value: fmt(t.downloads), sub: delta(t.downloads, P('downloads')) },
    { label: 'Conversion', value: t.visitors ? pct(t.downloads, t.visitors) : '—', sub: 'Visitors who downloaded a folder' },
    { label: 'Time on site', value: secs(s.avg_seconds), sub: 'Average visit length' },
  ]);
  tiles('vtiles', [
    { label: 'Visitors', value: fmt(t.visitors), sub: delta(t.visitors, P('visitors')) },
    { label: 'Countries', value: fmt(t.countries), sub: delta(t.countries, P('countries')) },
    { label: 'Visits', value: fmt(s.sessions), sub: 'Separate browsing sessions' },
    { label: 'Bounce', value: s.bounce == null ? '—' : Math.round(s.bounce) + '%', sub: 'Left without doing anything' },
  ]);
  drawMain(j);

  placeBars('ovCountries', d.countries ? d.countries.slice(0, 6) : null, 'No visitors yet.');
  breakdown('ovReferrers', d.referrers ? d.referrers.slice(0, 6) : null, 'n', 'No visitors yet.');
  bars('funnel', d.totals ? [
    ['Visited the site', 'visitors'], ['Loaded a video', 'loaded'], ['Pressed “Unreel it”', 'started'],
    ['Finished with results', 'finished'], ['Downloaded the folder', 'downloads'], ['Copied the AI prompt', 'prompts'],
  ].map(([label, k]) => ({ label, value: +t[k] || 0 })) : null, +t.visitors || 0);

  placeBars('countries', d.countries, 'No visitors yet.');
  placeBars('cities', d.cities, 'No visitors yet.');
  donut('devices', d.devices);
  for (const k of ['os', 'browsers', 'languages', 'referrers', 'pages']) breakdown(k, d[k], 'n', 'No visitors yet.');

  const ap = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
  if (d.hours) {
    const by = new Map(d.hours.map(r => [+r.hour, +r.n]));
    const pts = Array.from({ length: 24 }, (_, h) => ({ h, v: by.get(h) || 0 }));
    const marks = ($('#hours').clientWidth || 600) < 500 ? 6 : 3;
    columns('hours', pts, ['v'], { h: 170, label: 'Visitors by hour', tick: q => q.h % marks === 0 ? ap(q.h) : '', tip: q => [[ap(q.h) + '–' + ap((q.h + 1) % 24), fmt(q.v) + (q.v === 1 ? ' visitor' : ' visitors')]] });
  } else columns('hours', null);
  if (d.heat) {
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], tot = [0, 0, 0, 0, 0, 0, 0];
    d.heat.forEach(r => { tot[r.dow - 1] += +r.n; });
    columns('days', names.map((n, i) => ({ n, v: tot[i] })), ['v'], { h: 170, label: 'Visitors by weekday', tick: q => q.n.slice(0, 3), tip: q => [[q.n, fmt(q.v) + ' visitors']] });
  } else columns('days', null);
  heat('heat', d.heat);

  const tb = $('#sources'); tb.replaceChildren();
  if (!d.sources || !d.sources.length) { const tr = tb.insertRow(), c = tr.insertCell(); c.colSpan = 4; c.className = 'empty'; c.textContent = d.sources ? 'No videos yet.' : 'Did not load.'; }
  else for (const r of d.sources) { const tr = tb.insertRow(); tr.insertCell().textContent = nice(r.name); for (const k of ['loaded', 'unreels', 'downloads']) { const c = tr.insertCell(); c.className = 'num'; c.textContent = fmt(r[k]); } }
  const c = d.choices && d.choices[0];
  bars('choices', d.choices ? (c && +c.total ? [
    { label: 'Screenshots', value: +c.shots_on }, { label: 'Transcript', value: +c.trans_on },
    { label: 'Both together', value: +c.both_on }, { label: 'Clean screenshots (YouTube)', value: +c.clean_on },
  ] : []) : null, c ? +c.total : 0, 'No unreels yet.');
  breakdown('packs', d.packs, 'n', 'No downloads yet.');
  breakdown('tsources', d.tsources, 'n', 'No finished runs yet.');
  const ok = d.runs && d.runs.find(r => r.name === 'ok');
  bars('speed', d.runs ? (ok ? [
    { label: 'Time to finish', text: secs(ok.avg_seconds), noBar: true }, { label: 'Video length', text: secs(ok.avg_video), noBar: true },
    { label: 'Screenshots per run', value: ok.avg_shots, noBar: true }, { label: 'Transcript lines per run', value: ok.avg_lines, noBar: true },
  ] : []) : null, 0, 'No finished runs yet.');
  const lab = { ok: 'Worked', stopped: 'Stopped by the user', nothing: 'Ended with nothing' }, col = { ok: 'var(--ok)', stopped: 'var(--dim)', nothing: 'var(--bad)' };
  bars('results', d.runs ? d.runs.map(r => ({ label: lab[r.name] || r.name, value: +r.n, color: col[r.name] })) : null, d.runs ? d.runs.reduce((s2, r) => s2 + +r.n, 0) : 0, 'No runs yet.');

  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const when = v => { const at = new Date(String(v).replace(' ', 'T') + (/[Z+]/.test(v) ? '' : 'Z')); return isNaN(at) ? v : f.format(at); };
  const eb = $('#errors'); eb.replaceChildren();
  if (!d.errors || !d.errors.length) { const tr = eb.insertRow(), c2 = tr.insertCell(); c2.colSpan = 4; c2.className = 'empty'; c2.textContent = d.errors ? 'No problems in this period.' : 'Did not load.'; }
  else for (const r of d.errors) { const tr = eb.insertRow(); tr.insertCell().textContent = when(r.at); tr.insertCell().textContent = nice(r.source); tr.insertCell().textContent = r.shots_error || ''; tr.insertCell().textContent = r.transcript_error || ''; }

  const lb = $('#logins'); lb.replaceChildren();
  if (!d.logins || !d.logins.length) { const tr = lb.insertRow(), c3 = tr.insertCell(); c3.colSpan = 3; c3.className = 'empty'; c3.textContent = d.logins ? 'No sign-in attempts recorded yet.' : 'Did not load.'; }
  else for (const r of d.logins) {
    const tr = lb.insertRow(); tr.insertCell().textContent = when(r.at);
    const okc = +r.ok === 1 || r.ok === true, blocked = !okc && r.why;
    tr.insertCell().append(el('span', okc ? 'okc' : 'badc', okc ? 'Signed in' : blocked ? 'Blocked (locked)' : 'Wrong password'));
    tr.insertCell().textContent = [r.city, r.country].filter(Boolean).join(', ');
  }
}

load();
