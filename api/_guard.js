// Shared abuse guard for the API routes (files starting with "_" are not routes on Vercel).
//
// 1. Origin: browsers always send Origin/Referer, so this blocks other websites from using
//    Unreel's API from their pages. Scripts can fake it, which is what the rate limit is for.
// 2. Rate limit per visitor (IP) and route. Kept in memory per server instance: it stops
//    casual abuse; the hard ceilings are the spend limits set at Groq / Supadata.

const SITE = /^https:\/\/((www\.)?useunreel\.com|unreel-weld\.vercel\.app|unreel(-[\w-]+)?-edgarvalmana-5934s-projects\.vercel\.app)(\/|$)|^http:\/\/localhost(:\d+)?(\/|$)/;
const buckets = new Map();

export const fromSite = req => req.headers['sec-fetch-site'] === 'same-origin' || SITE.test(req.headers.origin || req.headers.referer || '');
export const ipOf = req => String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';

// true when this visitor may make another call to `route` (max calls per hour)
export function rateOk(req, route, max) {
  const key = route + '|' + ipOf(req), now = Date.now();
  const list = (buckets.get(key) || []).filter(t => now - t < 3600e3);
  if (list.length >= max) { buckets.set(key, list); return false; }
  list.push(now); buckets.set(key, list);
  if (buckets.size > 10000) for (const [k, v] of buckets) if (!v.some(t => now - t < 3600e3)) buckets.delete(k);
  return true;
}

// headers every API answer gets
export function baseHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

export const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
