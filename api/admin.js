// Private admin stats. One endpoint:
//   POST /api/admin?a=login   { password }  → sets a signed, HttpOnly session cookie
//   POST /api/admin?a=logout                → clears it
//   GET  /api/admin?a=stats                 → stats from PostHog (needs the cookie)
//
// Env vars (Vercel → Settings → Environment Variables):
//   ADMIN_PASSWORD        at least 16 characters. Changing it logs every session out.
//   POSTHOG_PERSONAL_KEY  a PostHog personal API key with only "Query: Read" access.
//   POSTHOG_PROJECT_ID    optional, defaults to 782775.
//
// Security notes:
// - The browser never sees the PostHog key. It only gets the numbers.
// - The queries are fixed below. Nothing the browser sends ends up in SQL.
// - Password check is constant-time; wrong tries are slowed down and limited per IP.
// - The session cookie is HttpOnly + Secure + SameSite=Strict, signed with HMAC, expires in 12 hours.
// - Login and logout only accept requests from the site itself (blocks cross-site form posts).

import crypto from 'node:crypto';

const COOKIE = '__Host-unreel_admin';
const SESSION_SECONDS = 12 * 3600;
const MAX_FAILS = 5, FAIL_WINDOW = 15 * 60e3;
const fails = new Map();             // ip → [timestamps]; per server instance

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

// ---------- fixed queries (last 30 days, Monterrey time) ----------
const W = "timestamp >= now() - INTERVAL 30 DAY";
const Q = {
  totals: `SELECT
    uniqIf(person_id, event = '$pageview' AND timestamp >= toStartOfDay(now('America/Monterrey'))) AS visitors_today,
    uniqIf(person_id, event = '$pageview' AND timestamp >= now() - INTERVAL 7 DAY) AS visitors_7d,
    uniqIf(person_id, event = '$pageview' AND timestamp < now() - INTERVAL 7 DAY AND timestamp >= now() - INTERVAL 14 DAY) AS visitors_prev_7d,
    uniqIf(person_id, event = '$pageview') AS visitors_30d,
    countIf(event = '$pageview') AS views_30d,
    countIf(event = 'video_loaded') AS loaded_30d,
    countIf(event = 'unreel_started') AS started_30d,
    countIf(event = 'unreel_finished' AND JSONExtractString(properties, 'result') = 'ok') AS finished_30d,
    countIf(event = 'folder_downloaded') AS downloads_30d,
    countIf(event = 'prompt_copied') AS prompts_30d
    FROM events WHERE ${W}`,
  daily: `SELECT toString(toDate(toTimeZone(timestamp, 'America/Monterrey'))) AS day,
    uniqIf(person_id, event = '$pageview') AS visitors, countIf(event = '$pageview') AS views,
    countIf(event = 'unreel_started') AS unreels, countIf(event = 'folder_downloaded') AS downloads
    FROM events WHERE ${W} GROUP BY day ORDER BY day`,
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
  countries: `SELECT coalesce(toString(properties.$geoip_country_name), 'Unknown') AS name, uniq(person_id) AS n
    FROM events WHERE ${W} AND event = '$pageview' GROUP BY name ORDER BY n DESC LIMIT 10`,
  devices: `SELECT coalesce(toString(properties.$device_type), 'Unknown') AS name, uniq(person_id) AS n
    FROM events WHERE ${W} AND event = '$pageview' GROUP BY name ORDER BY n DESC LIMIT 10`,
  browsers: `SELECT coalesce(toString(properties.$browser), 'Unknown') AS name, uniq(person_id) AS n
    FROM events WHERE ${W} AND event = '$pageview' GROUP BY name ORDER BY n DESC LIMIT 10`,
  referrers: `SELECT coalesce(toString(properties.$referring_domain), 'Unknown') AS name, uniq(person_id) AS n
    FROM events WHERE ${W} AND event = '$pageview' GROUP BY name ORDER BY n DESC LIMIT 10`,
  hours: `SELECT toHour(toTimeZone(timestamp, 'America/Monterrey')) AS hour, uniq(person_id) AS n
    FROM events WHERE ${W} AND event = '$pageview' GROUP BY hour ORDER BY hour`,
  errors: `SELECT toString(timestamp) AS at, JSONExtractString(properties, 'source') AS source,
    JSONExtractString(properties, 'shots_error') AS shots_error, JSONExtractString(properties, 'transcript_error') AS transcript_error
    FROM events WHERE ${W} AND event = 'unreel_finished'
    AND (JSONExtractString(properties, 'shots_error') != '' OR JSONExtractString(properties, 'transcript_error') != '')
    ORDER BY timestamp DESC LIMIT 25`,
};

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
    if (list.length >= MAX_FAILS) return res.status(429).json({ error: 'Too many wrong tries. Wait 15 minutes.' });
    const { password } = await readJson(req);
    const ok = typeof password === 'string' && password.length <= 256 && crypto.timingSafeEqual(sha(password), sha(pw));
    if (!ok) {
      list.push(now); fails.set(ip, list);
      if (fails.size > 5000) for (const [k, v] of fails) if (!v.some(t => now - t < FAIL_WINDOW)) fails.delete(k);
      await sleep(900 + Math.random() * 400);
      return res.status(401).json({ error: 'Wrong password.' });
    }
    fails.delete(ip);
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
    const names = Object.keys(Q);
    const out = await Promise.allSettled(names.map(n => hogql(Q[n])));
    const data = {}, failed = [];
    names.forEach((n, i) => { if (out[i].status === 'fulfilled') data[n] = out[i].value; else { data[n] = null; failed.push(n); } });
    return res.status(200).json({ at: new Date().toISOString(), data, failed });
  }

  return res.status(404).json({ error: 'Not found' });
}
