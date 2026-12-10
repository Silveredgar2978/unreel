// Sign-in sessions for the API dashboard: a signed, HttpOnly cookie with the account id.
// Signing key: SESSION_SECRET if set, otherwise derived from the database token (so no extra setup).
import crypto from 'node:crypto';

const COOKIE = '__Host-unreel_s', DAYS = 30;
const b64u = b => Buffer.from(b).toString('base64url');
const secret = () => crypto.createHmac('sha256', 'unreel-session-v1')
  .update(process.env.SESSION_SECRET || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').digest();

export function setSession(res, id) {
  const body = b64u(JSON.stringify({ id, exp: Math.floor(Date.now() / 1000) + DAYS * 86400 }));
  const sig = b64u(crypto.createHmac('sha256', secret()).update(body).digest());
  res.setHeader('Set-Cookie', `${COOKIE}=${body}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`);
}
export function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}
// → account id or null
export function sessionId(req) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [body, sig] = raw.slice(COOKIE.length + 1).split('.');
  if (!body || !sig || body.length > 400) return null;
  const want = crypto.createHmac('sha256', secret()).update(body).digest();
  let got; try { got = Buffer.from(sig, 'base64url'); } catch (_) { return null; }
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { const j = JSON.parse(Buffer.from(body, 'base64url').toString()); return j.exp > Date.now() / 1000 && /^[a-f0-9]{64}$/.test(j.id) ? j.id : null; }
  catch (_) { return null; }
}

// passwords: scrypt with a random salt
export const hashPw = pw => new Promise((ok, no) => {
  const salt = crypto.randomBytes(16);
  crypto.scrypt(String(pw), salt, 32, (e, k) => e ? no(e) : ok(salt.toString('hex') + ':' + k.toString('hex')));
});
export const checkPw = (pw, stored) => new Promise(ok => {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return ok(false);
  crypto.scrypt(String(pw), Buffer.from(salt, 'hex'), 32, (e, k) => ok(!e && crypto.timingSafeEqual(k, Buffer.from(hash, 'hex'))));
});
