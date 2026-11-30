// TikTok link → { id, title, author, url }. Follows short links (vm.tiktok.com, tiktok.com/t/…)
// and reads the caption from TikTok's public oEmbed, so the folder can be named after the video.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const isTikTok = h => /(^|\.)tiktok\.com$/.test(h);

export default async function handler(req, res) {
  let u;
  try { u = new URL(new URL(req.url, 'http://x').searchParams.get('url') || ''); }
  catch (_) { return res.status(400).json({ error: 'Bad link.' }); }
  if (!isTikTok(u.hostname)) return res.status(400).json({ error: 'Only TikTok links.' });

  let final = u.href;
  try {
    for (let i = 0; i < 5 && !/\/(video|photo)\/\d+/.test(final); i++) {
      const r = await fetch(final, { redirect: 'manual', headers: { 'User-Agent': UA } });
      const loc = r.headers.get('location');
      if (!loc) break;
      const next = new URL(loc, final);
      if (!isTikTok(next.hostname)) break;
      final = next.href;
    }
  } catch (_) {}
  const id = (final.match(/\/(?:video|photo)\/(\d+)/) || [])[1] || null;

  let title = '', author = '';
  try {
    const o = await (await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(final), { headers: { 'User-Agent': UA } })).json();
    title = (o.title || '').trim(); author = o.author_unique_id || o.author_name || '';
  } catch (_) {}

  res.setHeader('Cache-Control', 's-maxage=86400');
  return res.status(200).json({ id, title, author, url: final });
}
