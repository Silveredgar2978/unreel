// Tiny Upstash Redis client (REST, no packages). Stores API keys and credits.
// Env vars: added automatically when you connect Upstash Redis in Vercel → Storage
// (KV_REST_API_URL + KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
import crypto from 'node:crypto';

const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const dbReady = () => !!(URL_() && TOKEN());

// redis('HGET', 'k', 'f') → result
export async function redis(...cmd) {
  const r = await fetch(URL_(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd.map(String)),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('db: ' + (j.error || r.status));
  return j.result;
}

// Keys are shown once and only their hash is stored, so a database leak doesn't leak keys.
export const hashKey = k => crypto.createHash('sha256').update(String(k)).digest('hex');
export const newKey = () => 'unr_' + crypto.randomBytes(24).toString('base64url');
const KEY = /^unr_[A-Za-z0-9_-]{32}$/;

// key from "Authorization: Bearer unr_…" or "x-api-key: unr_…" → account id, or null.
// Keys made from the dashboard point to their user's account (key:<hash> → account id).
// Older keys made without an account are their own account (acct:<hash>).
export const keyFrom = req => String(req.headers['x-api-key'] || req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
export async function account(req) {
  const raw = keyFrom(req);
  if (!KEY.test(raw)) return null;
  const h = hashKey(raw);
  const owner = await redis('GET', 'key:' + h);
  if (owner) { redis('HSET', 'keyuse:' + owner, h.slice(0, 12), Date.now()).catch(() => {}); return owner; }
  return (await redis('EXISTS', 'acct:' + h)) ? h : null;
}
export const credits = async h => +(await redis('HGET', 'acct:' + h, 'credits')) || 0;
export const addCredits = (h, n) => redis('HINCRBY', 'acct:' + h, 'credits', Math.round(n));

// API answers can be called from any site or script (keys, no cookies)
export function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, x-api-key, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}
