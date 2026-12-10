// Unreel API accounts. Signed-in pages (useunreel.com/signin, /dashboard) use a session cookie;
// scripts use their API key.
//
//   POST ?a=signup  { email, password }  → creates the account (30 free credits) and signs in
//   POST ?a=login   { email, password }  → signs in
//   POST ?a=logout
//   GET  ?a=me                            → { email, credits, calls, keys:[…] }       (signed in)
//   POST ?a=newkey  { name }              → { key }  shown once                      (signed in)
//   POST ?a=delkey  { id }                                                            (signed in)
//   POST ?a=buy     { packs }             → { url }  Stripe checkout                 (signed in or key)
//   GET  (no a)                           → { credits, calls }                       (key)
//
// Env vars: Upstash Redis (see _db.js), STRIPE_SECRET_KEY.

import crypto from 'node:crypto';
import { fromSite, ipOf, baseHeaders } from '../_guard.js';
import { redis, dbReady, account, hashKey, newKey, cors } from '../_db.js';
import { setSession, clearSession, sessionId, hashPw, checkPw } from '../_session.js';

export const FREE_CREDITS = 30, PACK_CREDITS = 1000, PACK_CENTS = 1000, MAX_KEYS = 10;
const PACKS = [1, 5, 10, 25];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const err = (res, code, msg) => res.status(code).json({ error: msg });

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  let s = '';
  for await (const c of req) { s += c; if (s.length > 4096) break; }
  try { return JSON.parse(s); } catch (_) { return {}; }
}
// counts an event per IP; true while under the limit
async function under(name, req, max, seconds) {
  const k = `lim:${name}:${hashKey(ipOf(req)).slice(0, 32)}`;
  const n = await redis('INCR', k); if (n === 1) await redis('EXPIRE', k, seconds);
  return n <= max;
}
const hgetall = async k => { const a = await redis('HGETALL', k) || []; const o = {}; for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1]; return o; };

async function checkout(res, acct, packs) {
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) return err(res, 503, 'Payments aren’t switched on yet.');
  const site = 'https://www.useunreel.com';
  const form = new URLSearchParams({
    mode: 'payment',
    success_url: site + '/dashboard?paid=1',
    cancel_url: site + '/dashboard',
    'line_items[0][quantity]': packs,
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': PACK_CENTS,
    'line_items[0][price_data][product_data][name]': 'Unreel API · 1,000 credits',
    'metadata[acct]': acct,
    'metadata[credits]': packs * PACK_CREDITS,
  });
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST', headers: { Authorization: `Bearer ${sk}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) { console.error('stripe', j?.error?.message); return err(res, 502, 'Couldn’t open checkout. Try again.'); }
  return res.status(200).json({ url: j.url });
}

export default async function handler(req, res) {
  baseHeaders(res);
  const q = new URL(req.url, 'http://x').searchParams, a = q.get('a') || '';
  const pageAction = ['signup', 'login', 'logout', 'me', 'newkey', 'delkey'].includes(a);
  if (!pageAction && cors(req, res)) return;            // only key-based calls are open to other sites
  if (!dbReady()) return err(res, 503, 'The API isn’t switched on yet.');
  if (req.method === 'POST' && pageAction && !fromSite(req)) return err(res, 403, 'Use useunreel.com.');

  try {
    if (a === 'signup' || a === 'login') {
      if (req.method !== 'POST') return err(res, 405, 'POST only.');
      const b = await readJson(req);
      const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
      if (!EMAIL.test(email)) return err(res, 400, 'Enter a valid email.');
      if (pw.length < 8 || pw.length > 200) return err(res, 400, 'Password needs at least 8 characters.');
      const uk = 'user:' + hashKey(email);

      if (a === 'signup') {
        if (!(await under('signup', req, 5, 86400))) return err(res, 429, 'Too many new accounts from here today.');
        const id = crypto.randomBytes(32).toString('hex');
        const pwh = await hashPw(pw);
        if (!(await redis('HSETNX', uk, 'id', id))) return err(res, 409, 'That email already has an account. Sign in instead.');
        await redis('HSET', uk, 'pw', pwh, 'email', email, 'created', Date.now());
        await redis('HSET', 'acct:' + id, 'credits', FREE_CREDITS, 'calls', 0, 'email', email, 'created', Date.now());
        setSession(res, id);
        return res.status(200).json({ ok: true });
      }

      if (!(await under('login', req, 20, 3600))) return err(res, 429, 'Too many tries. Wait an hour and try again.');
      const u = await hgetall(uk);
      const ok = await checkPw(pw, u.pw || 'aa:' + '0'.repeat(64));      // same work whether or not the email exists
      if (!u.id || !ok) return err(res, 401, 'Wrong email or password.');
      setSession(res, u.id);
      return res.status(200).json({ ok: true });
    }

    if (a === 'logout') { clearSession(res); return res.status(200).json({ ok: true }); }

    const sid = sessionId(req);
    if (a === 'me') {
      if (!sid) return err(res, 401, 'Not signed in.');
      const [acct, keys, uses] = await Promise.all([hgetall('acct:' + sid), hgetall('ukeys:' + sid), hgetall('keyuse:' + sid)]);
      const list = Object.entries(keys).map(([id, v]) => { const k = JSON.parse(v); return { id, name: k.name, hint: k.hint, created: k.created, used: +uses[id] || null }; })
        .sort((x, y) => y.created - x.created);
      return res.status(200).json({ email: acct.email, credits: Math.max(0, +acct.credits || 0), calls: +acct.calls || 0, paid_cents: +acct.paid_cents || 0, keys: list, packs: PACKS });
    }
    if (a === 'newkey') {
      if (!sid) return err(res, 401, 'Not signed in.');
      if (req.method !== 'POST') return err(res, 405, 'POST only.');
      const b = await readJson(req);
      const name = String(b.name || 'My key').replace(/[<>]/g, '').trim().slice(0, 40) || 'My key';
      if ((await redis('HLEN', 'ukeys:' + sid)) >= MAX_KEYS) return err(res, 400, `You can have up to ${MAX_KEYS} keys. Delete one first.`);
      const key = newKey(), h = hashKey(key), id = h.slice(0, 12);
      await redis('SET', 'key:' + h, sid);
      await redis('HSET', 'ukeys:' + sid, id, JSON.stringify({ name, hint: key.slice(0, 8) + '…' + key.slice(-4), created: Date.now(), h }));
      return res.status(200).json({ key, id, name });
    }
    if (a === 'delkey') {
      if (!sid) return err(res, 401, 'Not signed in.');
      if (req.method !== 'POST') return err(res, 405, 'POST only.');
      const id = String((await readJson(req)).id || '');
      if (!/^[a-f0-9]{12}$/.test(id)) return err(res, 400, 'Bad key id.');
      const v = await redis('HGET', 'ukeys:' + sid, id);
      if (!v) return err(res, 404, 'Key not found.');
      await redis('DEL', 'key:' + JSON.parse(v).h);
      await redis('HDEL', 'ukeys:' + sid, id);
      await redis('HDEL', 'keyuse:' + sid, id);
      return res.status(200).json({ ok: true });
    }

    const acct = sid || await account(req);
    if (!acct) return err(res, 401, 'Sign in at https://www.useunreel.com/signin, or send your API key.');

    if (a === 'buy') {
      if (req.method !== 'POST') return err(res, 405, 'POST only.');
      const b = await readJson(req);
      const packs = PACKS.includes(+b.packs) ? +b.packs : Math.min(25, Math.max(1, parseInt(q.get('packs'), 10) || 1));
      return checkout(res, acct, packs);
    }

    if (req.method !== 'GET') return err(res, 405, 'GET only.');
    const [c, calls] = await redis('HMGET', 'acct:' + acct, 'credits', 'calls');
    return res.status(200).json({ credits: Math.max(0, +c || 0), calls: +calls || 0 });
  } catch (e) {
    console.error('v1/account', e);
    return err(res, 500, 'Something went wrong. Try again.');
  }
}
