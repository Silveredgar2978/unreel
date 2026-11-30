// GET /api/yt?id=VIDEO_ID&info=1 → { title, duration, width, height }
// GET /api/yt?id=VIDEO_ID (with a Range header) → the video's bytes, a few MB at a time
//
// A small relay, like yt-dlp: the server asks YouTube for the video, and the browser
// plays it from here. The screenshots are still made in the user's browser.
// The video is never stored. Only public videos work (not private, members-only or age-restricted).

import { Innertube } from 'youtubei.js';

const CHUNK = Number(process.env.YT_CHUNK) || 3 * 1024 * 1024;   // Vercel responses must stay under 4.5 MB
const MAX_SECONDS = 3 * 60 * 60;         // 3 hours
const CLIENTS = ['ANDROID_VR', 'TV', 'IOS', 'WEB_EMBEDDED', 'MWEB', 'WEB'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

let yt;                                   // one YouTube session per server instance
const cache = new Map();                  // id → { at, src }
export const _cache = cache;              // used by tests

async function session() {
  if (!yt) yt = Innertube.create({ retrieve_player: true, generate_session_locally: true });
  try { return await yt; } catch (e) { yt = null; throw e; }
}

// Best video-only MP4 (H.264) up to 720p; if none, a normal MP4 with sound
function pick(sd) {
  const ok = f => f && f.mime_type && f.content_length && f.mime_type.startsWith('video/mp4') && /avc1/.test(f.mime_type);
  const adaptive = (sd.adaptive_formats || []).filter(f => ok(f) && f.height && f.height <= 720)
    .sort((a, b) => b.height - a.height || (b.bitrate || 0) - (a.bitrate || 0));
  if (adaptive.length) return adaptive[0];
  const muxed = (sd.formats || []).filter(ok).sort((a, b) => (b.height || 0) - (a.height || 0));
  return muxed[0] || null;
}

async function resolve(id, fresh) {
  const hit = cache.get(id);
  if (!fresh && hit && Date.now() - hit.at < 20 * 60 * 1000) return hit.src;
  const s = await session();
  let lastErr = 'YouTube didn’t share this video.';
  for (const client of CLIENTS) {
    try {
      const info = await s.getBasicInfo(id, { client });
      const ps = info.playability_status || {};
      if (ps.status && ps.status !== 'OK') { lastErr = ps.reason || ps.status; continue; }
      const sd = info.streaming_data;
      if (!sd) continue;
      const f = pick(sd);
      if (!f) continue;
      const url = await f.decipher(s.session.player);
      if (!url) continue;
      // make sure the link really works from here before using it
      const test = await fetch(url, { headers: { Range: 'bytes=0-1', 'User-Agent': UA } });
      if (test.status !== 206 && test.status !== 200) continue;
      const d = info.basic_info || {};
      const src = {
        url, size: Number(f.content_length), mime: (f.mime_type || 'video/mp4').split(';')[0],
        title: d.title || 'YouTube video ' + id, duration: d.duration || (f.approx_duration_ms || 0) / 1000,
        width: f.width || 0, height: f.height || 0, client,
      };
      if (src.duration > MAX_SECONDS) throw new Error('This video is longer than 3 hours.');
      cache.set(id, { at: Date.now(), src });
      return src;
    } catch (e) {
      if (/3 hours/.test(e.message)) throw e;
      lastErr = e.message || lastErr;
    }
  }
  throw new Error(lastErr);
}

function allowed(req) {
  const from = req.headers.origin || req.headers.referer || '';
  if (!from) return true;
  try {
    const h = new URL(from).hostname;
    return h === 'useunreel.com' || h.endsWith('.useunreel.com') || h.endsWith('.vercel.app') || h === 'localhost' || h === '127.0.0.1';
  } catch (_) { return false; }
}

export default async function handler(req, res) {
  const id = String(req.query.id || '');
  if (!/^[\w-]{11}$/.test(id)) return res.status(400).json({ error: 'That doesn’t look like a YouTube link.' });
  if (!allowed(req)) return res.status(403).json({ error: 'Not allowed.' });

  if (req.query.info) {
    try {
      const s = await resolve(id);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ title: s.title, duration: s.duration, width: s.width, height: s.height });
    } catch (e) {
      return res.status(502).json({ error: 'Couldn’t load this video from YouTube (' + e.message + '). Download it and upload the file instead.' });
    }
  }

  // Bytes: answer the browser's Range request with at most CHUNK bytes
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  for (let attempt = 0; attempt < 2; attempt++) {
    let s;
    try { s = await resolve(id, attempt > 0); } catch (e) { return res.status(502).json({ error: e.message }); }
    const start = m ? Math.min(Number(m[1]), s.size - 1) : 0;
    const want = m && m[2] ? Number(m[2]) : s.size - 1;
    const end = Math.min(want, start + CHUNK - 1, s.size - 1);
    const up = await fetch(s.url, { headers: { Range: `bytes=${start}-${end}`, 'User-Agent': UA } });
    if (up.status === 403 || up.status === 410) { cache.delete(id); continue; }   // link expired → get a new one
    if (!up.ok) return res.status(502).json({ error: 'YouTube said ' + up.status });
    const body = Buffer.from(await up.arrayBuffer());
    res.status(206);
    res.setHeader('Content-Type', s.mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Range', `bytes ${start}-${start + body.length - 1}/${s.size}`);
    res.setHeader('Content-Length', body.length);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.end(body);
  }
  return res.status(502).json({ error: 'YouTube stopped sharing this video. Try again.' });
}
