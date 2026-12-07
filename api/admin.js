// Private admin stats. One endpoint:
//   POST /api/admin?a=login   { password }  → sets a signed, HttpOnly session cookie
//   POST /api/admin?a=logout                → clears it
//   GET  /api/admin?a=stats&r=30d           → stats from PostHog (needs the cookie). r: today, yesterday, 7d, 30d, 90d, year, all
//
// Env vars (Vercel → Settings → Environment Variables):
//   ADMIN_PASSWORD        at least 16 characters. Changing it logs every session out.
//   POSTHOG_PERSONAL_KEY  a PostHog personal API key with only "Query: Read" access.
//   POSTHOG_PROJECT_ID    optional, defaults to 782775.
//
// Security notes:
// - The browser never sees the PostHog key. It only gets the numbers.
// - The queries are fixed below. Nothing the browser sends ends up in SQL.
// - Password check is constant-time and slowed down. 3 wrong tries locks a device for 24 hours;
//   10 wrong tries from anywhere closes login for 1 hour. Tries are stored (as PostHog events) so restarts don't reset them.
// - The session cookie is HttpOnly + Secure + SameSite=Strict, signed with HMAC, expires in 12 hours.
// - Login and logout only accept requests from the site itself (blocks cross-site form posts).

import crypto from 'node:crypto';

const COOKIE = '__Host-unreel_admin';
const SESSION_SECONDS = 12 * 3600;
const FAIL_WINDOW = 24 * 3600e3;
const fails = new Map();             // ip → [timestamps]; fast check on this server instance
const allFails = [];                 // every wrong try on this instance (timestamps)

const PROJECT = () => process.env.POSTHOG_PROJECT_ID || '782775';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const b64u = buf => Buffer.from(buf).toString('base64url');

function signingKey() {
  const pw = process.env.ADMIN_PASSWORD || '';
  return crypto.createHmac('sha256', 'unreel-admin-session-v1').update(pw).digest();
}
function makeToken() {
  const body = b64u(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS, n: b64u(crypto.randomBytes(12)) }));
  const sig = b64u(crypto.createHmac('sha256', signingKey()).update(body).digest());
  return body + '.' + sig;
}
function validToken(tok) {
  if (!tok || typeof tok !== 'string' || tok.length > 400) return false;
  const [body, sig] = tok.split('.');
  if (!body || !sig) return false;
  const want = crypto.createHmac('sha256', signingKey()).update(body).digest();
  let got;
  try { got = Buffer.from(sig, 'base64url'); } catch (_) { return false; }
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return false;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()).exp > Date.now() / 1000; } catch (_) { return false; }
}
function cookieFrom(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}
function ipOf(req) { return String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown'; }
function sameSite(req) {
  const from = req.headers.origin || req.headers.referer || '';
  return /^https:\/\/((www\.)?useunreel\.com|unreel-weld\.vercel\.app|unreel(-[\w-]+)?-edgarvalmana-5934s-projects\.vercel\.app)(\/|$)|^http:\/\/localhost(:\d+)?(\/|$)/.test(from);
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  let s = '';
  for await (const c of req) { s += c; if (s.length > 4096) break; }
  try { return JSON.parse(s); } catch (_) { return {}; }
}

// ---------- fixed queries, by time range (Monterrey time) ----------
// The browser only sends a range NAME. It is checked against this list; nothing it sends reaches SQL.
const TZ = "'America/Monterrey'";
const DAY0 = `toStartOfDay(now(${TZ}))`;
const RANGES = {
  today:     { s: DAY0, e: 'now()', ps: `${DAY0} - INTERVAL 1 DAY`, pe: 'now() - INTERVAL 1 DAY', b: 'hour' },
  yesterday: { s: `${DAY0} - INTERVAL 1 DAY`, e: DAY0, ps: `${DAY0} - INTERVAL 2 DAY`, pe: `${DAY0} - INTERVAL 1 DAY`, b: 'hour' },
  '7d':      { s: 'now() - INTERVAL 7 DAY', e: 'now()', ps: 'now() - INTERVAL 14 DAY', pe: 'now() - INTERVAL 7 DAY', b: 'day' },
  '30d':     { s: 'now() - INTERVAL 30 DAY', e: 'now()', ps: 'now() - INTERVAL 60 DAY', pe: 'now() - INTERVAL 30 DAY', b: 'day' },
  '90d':     { s: 'now() - INTERVAL 90 DAY', e: 'now()', ps: 'now() - INTERVAL 180 DAY', pe: 'now() - INTERVAL 90 DAY', b: 'day' },
  year:      { s: 'now() - INTERVAL 365 DAY', e: 'now()', ps: 'now() - INTERVAL 730 DAY', pe: 'now() - INTERVAL 365 DAY', b: 'week' },
  all:       { s: "toDateTime('2026-09-01 00:00:00')", e: 'now()', ps: null, pe: null, b: 'week' },
};
const BUCKET = {
  hour: `formatDateTime(toStartOfHour(toTimeZone(timestamp, ${TZ})), '%Y-%m-%d %H:00')`,
  day: `toString(toDate(toTimeZone(timestamp, ${TZ})))`,
  week: `toString(toMonday(toTimeZone(timestamp, ${TZ})))`,
};
const TOTALS = (w) => `SELECT
    uniqIf(person_id, event = '$pageview') AS visitors,
    countIf(event = '$pageview') AS views,
    countIf(event = 'video_loaded') AS loaded,
    countIf(event = 'unreel_started') AS started,
    countIf(event = 'unreel_finished' AND JSONExtractString(properties, 'result') = 'ok') AS finished,
    countIf(event = 'folder_downloaded') AS downloads,
    countIf(event = 'prompt_copied') AS prompts,
    uniqIf(toString(properties.$geoip_country_code), event = '$pageview') AS countries
    FROM events WHERE ${w}`;
function queries(key) {
  const R = RANGES[key];
  const W = `timestamp >= ${R.s} AND timestamp < ${R.e}`;
  const PV = `${W} AND event = '$pageview'`;
  const top = (expr, n = 12) => `SELECT coalesce(nullIf(toString(${expr}), ''), 'Unknown') AS name, uniq(person_id) AS n
    FROM events WHERE ${PV} GROUP BY name ORDER BY n DESC LIMIT ${n}`;
  const q = {
    totals: TOTALS(W),
    live: `SELECT uniq(person_id) AS n FROM events WHERE event = '$pageview' AND timestamp >= now() - INTERVAL 30 MINUTE`,
    sessions: `SELECT count() AS sessions, round(avg($session_duration)) AS avg_seconds, round(100 * avg($is_bounce)) AS bounce
      FROM sessions WHERE $start_timestamp >= ${R.s} AND $start_timestamp < ${R.e}`,
    series: `SELECT ${BUCKET[R.b]} AS t,
      uniqIf(person_id, event = '$pageview') AS visitors, countIf(event = '$pageview') AS views,
      countIf(event = 'unreel_started') AS unreels, countIf(event = 'folder_downloaded') AS downloads
      FROM events WHERE ${W} GROUP BY t ORDER BY t`,
    countries: `SELECT coalesce(nullIf(toString(properties.$geoip_country_name), ''), 'Unknown') AS name,
      any(toString(properties.$geoip_country_code)) AS cc, uniq(person_id) AS n
      FROM events WHERE ${PV} GROUP BY name ORDER BY n DESC LIMIT 15`,
    cities: `SELECT concat(coalesce(nullIf(toString(properties.$geoip_city_name), ''), 'Unknown'), ', ', coalesce(nullIf(toString(properties.$geoip_country_code), ''), '?')) AS name,
      any(toString(properties.$geoip_country_code)) AS cc, uniq(person_id) AS n
      FROM events WHERE ${PV} GROUP BY name ORDER BY n DESC LIMIT 15`,
    devices: top('properties.$device_type', 6),
    os: top('properties.$os', 8),
    browsers: top('properties.$browser', 8),
    languages: top('properties.$browser_language', 10),
    referrers: top('properties.$referring_domain', 12),
    pages: top('properties.$pathname', 12),
    hours: `SELECT toHour(toTimeZone(timestamp, ${TZ})) AS hour, uniq(person_id) AS n FROM events WHERE ${PV} GROUP BY hour ORDER BY hour`,
    heat: `SELECT toDayOfWeek(toTimeZone(timestamp, ${TZ})) AS dow, toHour(toTimeZone(timestamp, ${TZ})) AS hour, uniq(person_id) AS n
      FROM events WHERE ${PV} GROUP BY dow, hour`,
    sources: `SELECT coalesce(nullIf(JSONExtractString(properties, 'source'), ''), 'unknown') AS name,
      countIf(event = 'video_loaded') AS loaded, countIf(event = 'unreel_started') AS unreels, countIf(event = 'folder_downloaded') AS downloads
      FROM events WHERE ${W} AND event IN ('video_loaded', 'unreel_started', 'folder_downloaded')
      GROUP BY name ORDER BY unreels DESC, loaded DESC LIMIT 20`,
    runs: `SELECT coalesce(nullIf(JSONExtractString(properties, 'result'), ''), 'unknown') AS name, count() AS n,
      round(avg(JSONExtractFloat(properties, 'seconds'))) AS avg_seconds, round(avg(JSONExtractFloat(properties, 'video_seconds'))) AS avg_video,
      round(avg(JSONExtractFloat(properties, 'screenshots'))) AS avg_shots, round(avg(JSONExtractFloat(properties, 'transcript_lines'))) AS avg_lines
      FROM events WHERE ${W} AND event = 'unreel_finished' GROUP BY name ORDER BY n DESC`,
    choices: `SELECT count() AS total,
      countIf(JSONExtractRaw(properties, 'screenshots') = 'true') AS shots_on,
      countIf(JSONExtractRaw(properties, 'transcript') = 'true') AS trans_on,
      countIf(JSONExtractRaw(properties, 'screenshots') = 'true' AND JSONExtractRaw(properties, 'transcript') = 'true') AS both_on,
      countIf(JSONExtractRaw(properties, 'clean') = 'true') AS clean_on
      FROM events WHERE ${W} AND event = 'unreel_started'`,
    packs: `SELECT coalesce(nullIf(JSONExtractString(properties, 'as'), ''), 'unknown') AS name, count() AS n
      FROM events WHERE ${W} AND event = 'folder_downloaded' GROUP BY name ORDER BY n DESC LIMIT 10`,
    tsources: `SELECT coalesce(nullIf(JSONExtractString(properties, 'transcript'), ''), 'none') AS name, count() AS n
      FROM events WHERE ${W} AND event = 'unreel_finished' GROUP BY name ORDER BY n DESC LIMIT 8`,
    errors: `SELECT toString(timestamp) AS at, JSONExtractString(properties, 'source') AS source,
      JSONExtractString(properties, 'shots_error') AS shots_error, JSONExtractString(properties, 'transcript_error') AS transcript_error
      FROM events WHERE ${W} AND event = 'unreel_finished'
      AND (JSONExtractString(properties, 'shots_error') != '' OR JSONExtractString(properties, 'transcript_error') != '')
      ORDER BY timestamp DESC LIMIT 25`,
    logins: `SELECT toString(timestamp) AS at, event = 'admin_login_ok' AS ok,
      coalesce(nullIf(toString(properties.$geoip_country_name), ''), '?') AS country, coalesce(nullIf(toString(properties.$geoip_city_name), ''), '') AS city,
      JSONExtractString(properties, 'why') AS why
      FROM events WHERE event IN ('admin_login_ok', 'admin_login_failed', 'admin_login_blocked') AND timestamp >= now() - INTERVAL 30 DAY
      ORDER BY timestamp DESC LIMIT 30`,
  };
  if (R.ps) q.prev = TOTALS(`timestamp >= ${R.ps} AND timestamp < ${R.pe}`);
  return { q, bucket: R.b };
}

// ---------- remembered login attempts (stored as PostHog events, so they survive server restarts) ----------
const PH_PUBLIC = 'phc_v97Tcg255y5yMDzfUB8UfbamkNkGnsKSvHpbyP9GSg25';
const IP_FAILS = 3, IP_WINDOW_H = 24, ALL_FAILS = 10, ALL_WINDOW_H = 1;
const ipHash = ip => crypto.createHmac('sha256', signingKey()).update('ip:' + ip).digest('hex').slice(0, 24);
async function remember(event, ip, extra) {
  try {
    await fetch('https://us.i.posthog.com/i/v0/e/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: PH_PUBLIC, event, distinct_id: 'admin-guard',
        properties: { h: ipHash(ip), $ip: ip, $process_person_profile: false, ...(extra || {}) } }),
      signal: AbortSignal.timeout(2500),
    });
  } catch (_) {}
}
async function storedFails(ip) {
  if (!process.env.POSTHOG_PERSONAL_KEY) return { mine: 0, all: 0 };
  const h = ipHash(ip);
  if (!/^[0-9a-f]{24}$/.test(h)) return { mine: 0, all: 0 };
  try {
    const [r] = await hogql(`SELECT countIf(JSONExtractString(properties, 'h') = '${h}') AS mine,
      countIf(timestamp >= now() - INTERVAL ${ALL_WINDOW_H} HOUR) AS all
      FROM events WHERE event = 'admin_login_failed' AND timestamp >= now() - INTERVAL ${IP_WINDOW_H} HOUR`);
    return { mine: +r.mine || 0, all: +r.all || 0 };
  } catch (_) { return { mine: 0, all: 0 }; }
}

async function hogql(query) {
  const r = await fetch(`https://us.posthog.com/api/projects/${PROJECT()}/query/`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.POSTHOG_PERSONAL_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query } }),
  });
  if (!r.ok) throw new Error('PostHog ' + r.status);
  const j = await r.json();
  const cols = j.columns || [];
  return (j.results || []).map(row => Object.fromEntries(cols.map((c, i) => [c, row[i]])));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const a = String((req.query && req.query.a) || '');
  const pw = process.env.ADMIN_PASSWORD || '';
  if (pw.length < 16) return res.status(503).json({ error: 'Admin is not set up yet (ADMIN_PASSWORD missing or shorter than 16 characters).' });

  if (a === 'login') {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    if (!sameSite(req)) return res.status(403).json({ error: 'Forbidden' });
    const ip = ipOf(req), now = Date.now();
    const list = (fails.get(ip) || []).filter(t => now - t < FAIL_WINDOW);
    while (allFails.length && now - allFails[0] > ALL_WINDOW_H * 3600e3) allFails.shift();
    const st = await storedFails(ip);
    const mine = Math.max(list.length, st.mine), all = Math.max(allFails.length, st.all);
    if (mine >= IP_FAILS) { await remember('admin_login_blocked', ip, { why: 'device' }); return res.status(429).json({ error: 'Locked. Too many wrong tries from this device. Try again in 24 hours.' }); }
    if (all >= ALL_FAILS) { await remember('admin_login_blocked', ip, { why: 'everyone' }); return res.status(429).json({ error: 'Login is closed for 1 hour because of too many wrong tries.' }); }
    const { password } = await readJson(req);
    const ok = typeof password === 'string' && password.length <= 256 && crypto.timingSafeEqual(sha(password), sha(pw));
    if (!ok) {
      list.push(now); fails.set(ip, list); allFails.push(now);
      if (fails.size > 5000) for (const [k, v] of fails) if (!v.some(t => now - t < FAIL_WINDOW)) fails.delete(k);
      await remember('admin_login_failed', ip);
      await sleep(900 + Math.random() * 400);
      const left = IP_FAILS - (mine + 1);
      return res.status(401).json({ error: left > 0 ? `Wrong password. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Wrong password. Locked for 24 hours.' });
    }
    fails.delete(ip);
    await remember('admin_login_ok', ip);
    res.setHeader('Set-Cookie', `${COOKIE}=${makeToken()}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`);
    return res.status(200).json({ ok: true });
  }

  if (a === 'logout') {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    if (!sameSite(req)) return res.status(403).json({ error: 'Forbidden' });
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
    return res.status(200).json({ ok: true });
  }

  if (a === 'stats') {
    if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
    if (!validToken(cookieFrom(req))) return res.status(401).json({ error: 'Not signed in.' });
    if (!process.env.POSTHOG_PERSONAL_KEY) return res.status(503).json({ error: 'POSTHOG_PERSONAL_KEY is not set in Vercel.' });
    const key = String((req.query && req.query.r) || '30d');
    if (!Object.prototype.hasOwnProperty.call(RANGES, key)) return res.status(400).json({ error: 'Bad range' });
    const { q: Q, bucket } = queries(key);
    const names = Object.keys(Q);
    const out = await Promise.allSettled(names.map(n => hogql(Q[n])));
    const data = {}, failed = [];
    names.forEach((n, i) => { if (out[i].status === 'fulfilled') data[n] = out[i].value; else { data[n] = null; failed.push(n); } });
    return res.status(200).json({ at: new Date().toISOString(), range: key, bucket, data, failed });
  }

  return res.status(404).json({ error: 'Not found' });
}
