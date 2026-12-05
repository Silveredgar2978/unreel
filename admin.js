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
let last = null;

// ---------- auth ----------
async function api(a, opts) {
  const r = await fetch('/api/admin?a=' + a, { credentials: 'same-origin', cache: 'no-store', ...opts });
  let j = {}; try { j = await r.json(); } catch (_) {}
  return { status: r.status, j };
}
function show(which) {
  $('#login').classList.toggle('hidden', which !== 'login');
  $('#dash').classList.toggle('hidden', which !== 'dash');
  ['#logout', '#refresh'].forEach(s => $(s).classList.toggle('hidden', which !== 'dash'));
  if (which !== 'dash') $('#updated').textContent = '';
  if (which === 'login') setTimeout(() => $('#pw').focus(), 30);
}
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'Checking…'; $('#loginErr').textContent = '';
  const { status, j } = await api('login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
  btn.disabled = false; btn.textContent = 'Sign in';
  if (status === 200) { $('#pw').value = ''; load(); }
  else $('#loginErr').textContent = j.error || 'Could not sign in.';
});
$('#logout').addEventListener('click', async () => { await api('logout', { method: 'POST' }); last = null; show('login'); });
$('#refresh').addEventListener('click', () => load());

async function load() {
  $('#updated').textContent = 'Loading…';
  const { status, j } = await api('stats');
  if (status === 401) return show('login');
  if (status !== 200) { show('login'); $('#loginErr').textContent = j.error || 'Something went wrong.'; return; }
  last = j; show('dash'); render(j);
  $('#updated').textContent = 'Updated ' + new Date(j.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  const t = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b ? 'true' : 'false'));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== t));
  history.replaceState(null, '', '#' + t);
  if (last) render(last);   // charts size to their box, which was hidden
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

function render({ data: d }) {
  const t = (d.totals && d.totals[0]) || {};
  document.querySelectorAll('[data-k]').forEach(e => { e.textContent = d.totals ? fmt(t[e.dataset.k]) : '—'; });
  const wow = (+t.visitors_7d || 0) - (+t.visitors_prev_7d || 0), w = $('#wow');
  w.replaceChildren(); const s = el('span', wow > 0 ? 'up' : wow < 0 ? 'down' : '', wow > 0 ? '+' + fmt(wow) : wow < 0 ? '−' + fmt(-wow) : 'Same');
  w.append(s, ' vs the 7 days before');

  const lede = $('#lede'); lede.replaceChildren();
  const b = v => el('b', '', fmt(v));
  lede.append('Today ', b(t.visitors_today), ' people visited. In the last 30 days ', b(t.visitors_30d), ' people visited, Unreel ran ',
    b(t.started_30d), ' times and ', b(t.downloads_30d), ' folders were downloaded', t.visitors_30d ? ' (' + pct(t.downloads_30d, t.visitors_30d) + ' of visitors).' : '.');

  // daily: fill the last 30 days, Monterrey time
  if (d.daily) {
    const by = new Map(d.daily.map(r => [r.day, r]));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Monterrey' }).format(new Date());
    const end = new Date(today + 'T12:00:00Z'), pts = [];
    for (let i = 29; i >= 0; i--) {
      const dt = new Date(end - i * 864e5), key = dt.toISOString().slice(0, 10), r = by.get(key) || {};
      pts.push({ key, dt, visitors: +r.visitors || 0, unreels: +r.unreels || 0, views: +r.views || 0, downloads: +r.downloads || 0 });
    }
    const md = dt => dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const every = ($('#daily').clientWidth || 600) < 500 ? 10 : 5;
    columns('daily', pts, ['visitors', 'unreels'], { h: 220, label: 'Visitors and unreels per day',
      tick: (p, i) => (29 - i) % every === 0 ? md(p.dt) : '',
      tip: p => [['', p.dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })], ['Visitors', fmt(p.visitors)], ['Page views', fmt(p.views)], ['Unreels', fmt(p.unreels)], ['Downloads', fmt(p.downloads)]] });
  } else columns('daily', null);

  bars('funnel', d.totals ? [
    ['Visited the site', 'visitors_30d'], ['Loaded a video', 'loaded_30d'], ['Pressed “Unreel it”', 'started_30d'],
    ['Finished with results', 'finished_30d'], ['Downloaded the folder', 'downloads_30d'], ['Copied the AI prompt', 'prompts_30d'],
  ].map(([label, k]) => ({ label, value: +t[k] || 0 })) : null, +t.visitors_30d || 0);

  // sources table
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

  const secs = v => v == null ? '—' : v < 60 ? Math.round(v) + ' sec' : Math.floor(v / 60) + ' min ' + String(Math.round(v % 60)).padStart(2, '0') + ' sec';
  const ok = d.runs && d.runs.find(r => r.name === 'ok');
  bars('speed', d.runs ? (ok ? [
    { label: 'Time to finish', text: secs(ok.avg_seconds), noBar: true }, { label: 'Video length', text: secs(ok.avg_video), noBar: true },
    { label: 'Screenshots per run', value: ok.avg_shots, noBar: true }, { label: 'Transcript lines per run', value: ok.avg_lines, noBar: true },
  ] : []) : null, 0, 'No finished runs yet.');
  const lab = { ok: 'Worked', stopped: 'Stopped by the user', nothing: 'Ended with nothing' }, col = { ok: 'var(--ok)', stopped: 'var(--dim)', nothing: 'var(--bad)' };
  bars('results', d.runs ? d.runs.map(r => ({ label: lab[r.name] || r.name, value: +r.n, color: col[r.name] })) : null, d.runs ? d.runs.reduce((s, r) => s + +r.n, 0) : 0, 'No runs yet.');

  for (const k of ['countries', 'devices', 'browsers', 'referrers']) breakdown(k, d[k], 'n', 'No visitors yet.');

  if (d.hours) {
    const by = new Map(d.hours.map(r => [+r.hour, +r.n]));
    const ap = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
    const pts = Array.from({ length: 24 }, (_, h) => ({ h, v: by.get(h) || 0 }));
    const marks = ($('#hours').clientWidth || 600) < 500 ? 6 : 3;
    columns('hours', pts, ['v'], { h: 160, label: 'Visitors by hour of day', tick: p => p.h % marks === 0 ? ap(p.h) : '', tip: p => [[ap(p.h) + '–' + ap((p.h + 1) % 24), fmt(p.v) + (p.v === 1 ? ' visitor' : ' visitors')]] });
  } else columns('hours', null);

  const eb = $('#errors'); eb.replaceChildren();
  if (!d.errors || !d.errors.length) { const tr = eb.insertRow(), c2 = tr.insertCell(); c2.colSpan = 4; c2.className = 'empty'; c2.textContent = d.errors ? 'No problems so far.' : 'Did not load.'; }
  else {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Monterrey', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    for (const r of d.errors) {
      const tr = eb.insertRow(), at = new Date(String(r.at).replace(' ', 'T') + (/[Z+]/.test(r.at) ? '' : 'Z'));
      tr.insertCell().textContent = isNaN(at) ? r.at : f.format(at);
      tr.insertCell().textContent = nice(r.source);
      tr.insertCell().textContent = r.shots_error || '';
      tr.insertCell().textContent = r.transcript_error || '';
    }
  }
}

load();
