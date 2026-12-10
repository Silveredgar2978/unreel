// Public API accounts (keys + credits).
//   POST /api/v1/account?a=new        → { key, credits }   free key with 30 credits (from useunreel.com/api only)
//   GET  /api/v1/account              → { credits, calls } (needs the key)
//   POST /api/v1/account?a=buy&packs=1 → { url }            Stripe checkout: $10 per 1,000 credits (needs the key)
//
// Env vars: Upstash Redis (see _db.js), STRIPE_SECRET_KEY.

import { fromSite, ipOf, baseHeaders } from '../_guard.js';
import { redis, dbReady, account, hashKey, newKey, cors } from '../_db.js';

export const FREE_CREDITS = 30, PACK_CREDITS = 1000, PACK_CENTS = 1000;
const NEW_KEYS_PER_IP_PER_DAY = 3;
const err = (res, code, msg) => res.status(code).json({ error: msg });

export default async function handler(req, res) {
  baseHeaders(res);
  if (cors(req, res)) return;
  if (!dbReady()) return err(res, 503, 'The API isn’t switched on yet.');
  const q = new URL(req.url, 'http://x').searchParams, a = q.get('a') || '';

  try {
    if (a === 'new') {
      if (req.method !== 'POST') return err(res, 405, 'POST only.');
      if (!fromSite(req)) return err(res, 403, 'Get a key at https://www.useunreel.com/api');
      const day = new Date().toISOString().slice(0, 10), ik = `newkey:${hashKey(ipOf(req))}:${day}`;
      const n = await redis('INCR', ik); if (n === 1) await redis('EXPIRE', ik, 90000);
      if (n > NEW_KEYS_PER_IP_PER_DAY) return err(res, 429, 'You’ve made enough keys today. Use one you already have.');
      const key = newKey();
      await redis('HSET', 'acct:' + hashKey(key), 'credits', FREE_CREDITS, 'calls', 0, 'created', Date.now());
      return res.status(200).json({ key, credits: FREE_CREDITS });
    }

    const acct = await account(req);
    if (!acct) return err(res, 401, 'Missing or wrong API key.');

    if (a === 'buy') {
      if (req.method !== 'POST') return err(res, 405, 'POST only.');
      const sk = process.env.STRIPE_SECRET_KEY;
      if (!sk) return err(res, 503, 'Payments aren’t switched on yet.');
      const packs = Math.min(10, Math.max(1, parseInt(q.get('packs'), 10) || 1));
      const site = 'https://www.useunreel.com';
      const form = new URLSearchParams({
        mode: 'payment',
        success_url: site + '/api?paid=1',
        cancel_url: site + '/api',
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

    if (req.method !== 'GET') return err(res, 405, 'GET only.');
    const [c, calls] = await redis('HMGET', 'acct:' + acct, 'credits', 'calls');
    return res.status(200).json({ credits: Math.max(0, +c || 0), calls: +calls || 0 });
  } catch (e) {
    console.error('v1/account', e);
    return err(res, 500, 'Something went wrong. Try again.');
  }
}
