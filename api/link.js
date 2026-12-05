// TikTok link → { id, title, author, url }. Follows short links (vm.tiktok.com, tiktok.com/t/…)
// and reads the caption from TikTok's public oEmbed, so the folder can be named after the video.
import { fromSite, rateOk, baseHeaders } from './_guard.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const isTikTok = h => /(^|\.)tiktok\.com$/.test(h);
// only plain https links on TikTok's own hosts, so the server can't be pointed anywhere else
const okUrl = u => u.protocol === 'https:' && !u.port && !u.username && !u.password && isTikTok(u.hostname);

export default async function handler(req, res) {
  baseHeaders(res);
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  if (!fromSite(req)) return res.status(403).json({ error: 'This only works from useunreel.com.' });
  if (!rateOk(req, 'link', 120)) return res.status(429).json({ error: 'Too many requests. Try again in a bit.' });
  let u;
  try { u = new URL((new URL(req.url, 'http://x').searchParams.get('url') || '').slice(0, 500)); }
  catch (_) { return res.status(400).json({ error: 'Bad link.' }); }
  if (!okUrl(u)) return res.status(400).json({ error: 'Only TikTok links.' });

  let final = u.href;
  try {
    for (let i = 0; i < 5 && !/\/(video|photo)\/\d+/.test(final); i++) {
      const r = await fetch(final, { redirect: 'manual', headers: { 'User-Agent': UA } });
      const loc = r.headers.get('location');
      if (!loc) break;
      const next = new URL(loc, final);
      if (!okUrl(next)) break;
      final = next.href;
    }
  } catch (_) {}
  const id = (final.match(/\/(?:video|photo)\/(\d{8,25})/) || [])[1] || null;

  let title = '', author = '';
  try {
    const o = await (await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(final), { headers: { 'User-Agent': UA } })).json();
    title = String(o.title || '').trim().slice(0, 300); author = String(o.author_unique_id || o.author_name || '').slice(0, 60);
  } catch (_) {}

  return res.status(200).json({ id, title, author, url: final });
}
