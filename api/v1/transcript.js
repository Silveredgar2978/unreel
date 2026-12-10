// Public API: any video link → timestamped transcript. Paid with credits.
//
//   GET /api/v1/transcript?url=<video link>&lang=en&format=json|text|md
//   Header: Authorization: Bearer unr_…
//
// Works with YouTube, TikTok, Instagram, X, Facebook and public video/audio file links (mp4, mp3, …).
// Price: 1 credit per started minute of video, at least 3 credits. Charged only when it works.
// Long videos without captions may answer 202 { status: "processing", job } — call again with ?job=<job>.
//
// YouTube captions are fetched for free when YouTube allows it; everything else goes through
// Supadata (SUPADATA_API_KEY), which also writes transcripts for videos that have no captions.

import { baseHeaders, LANG } from '../_guard.js';
import { redis, dbReady, account, credits, addCredits, cors } from '../_db.js';
import { videoId, fromYouTube } from '../youtube.js';

export const MIN_CREDITS = 3;
const PER_MINUTE_LIMIT = 30;                       // calls per key per minute
const SD = 'https://api.supadata.ai/v1/transcript';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PLATFORMS = [
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/], ['tiktok', /(^|\.)tiktok\.com$/],
  ['instagram', /(^|\.)instagram\.com$/], ['x', /(^|\.)(x\.com|twitter\.com)$/],
  ['facebook', /(^|\.)(facebook\.com|fb\.watch)$/],
];
const platformOf = u => (PLATFORMS.find(([, re]) => re.test(u.hostname)) || ['file'])[0];

const err = (res, code, msg, extra) => res.status(code).json({ error: msg, ...extra });
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const ts = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

function supaSegments(j) {
  if (!Array.isArray(j.content)) return null;
  return j.content.map(c => ({ start: c.offset / 1000, end: (c.offset + (c.duration || 0)) / 1000, text: clean(c.text) })).filter(s => s.text);
}

async function supadata(url, lang) {
  const key = process.env.SUPADATA_API_KEY;
  if (!key) throw Object.assign(new Error('Transcripts for this kind of link aren’t set up yet.'), { code: 503 });
  const q = `${SD}?url=${encodeURIComponent(url)}&mode=auto` + (lang ? `&lang=${lang}` : '');
  const r = await fetch(q, { headers: { 'x-api-key': key } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 202 && j.jobId) return { job: j.jobId };
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || 'Couldn’t get a transcript for that link.'), { code: r.status === 404 || r.status === 206 ? 404 : 502 });
  const segments = supaSegments(j);
  if (!segments?.length) throw Object.assign(new Error('No speech found in that video.'), { code: 404 });
  return { language: j.lang || null, segments };
}

// one look at a Supadata job → result, { job } (still working) or throws
async function jobStatus(job) {
  const r = await fetch(`${SD}/${encodeURIComponent(job)}`, { headers: { 'x-api-key': process.env.SUPADATA_API_KEY } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status === 'failed') throw Object.assign(new Error(j.error?.message || j.error || j.message || 'Transcript job failed.'), { code: 502 });
  const segments = j.status === 'completed' || Array.isArray(j.content) ? supaSegments(j) : null;
  if (!segments) return { job };
  if (!segments.length) throw Object.assign(new Error('No speech found in that video.'), { code: 404 });
  return { language: j.lang || null, segments };
}

async function waitJob(job, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await sleep(2500);
    const r = await jobStatus(job);
    if (!r.job) return r;
  }
  return { job };
}

function send(req, res, out, format) {
  if (format === 'text' || format === 'md') {
    const lines = out.segments.map(s => `[${ts(s.start)}] ${s.text}`).join('\n');
    const body = format === 'md'
      ? `# ${out.title || 'Transcript'}\n\nSource: ${out.url}\nLanguage: ${out.language || '?'} · Length: ${ts(out.duration)}\n\n${lines}\n`
      : lines + '\n';
    res.setHeader('Content-Type', (format === 'md' ? 'text/markdown' : 'text/plain') + '; charset=utf-8');
    res.setHeader('X-Credits-Used', out.credits_used); res.setHeader('X-Credits-Left', out.credits_left);
    return res.status(200).send(body);
  }
  return res.status(200).json({ ...out, text: out.segments.map(s => s.text).join(' ') });
}

export default async function handler(req, res) {
  baseHeaders(res);
  if (cors(req, res)) return;
  if (req.method !== 'GET') return err(res, 405, 'GET only.');
  if (!dbReady()) return err(res, 503, 'The API isn’t switched on yet.');

  try {
    const acct = await account(req);
    if (!acct) return err(res, 401, 'Missing or wrong API key. Get one at https://www.useunreel.com/api');

    const minute = Math.floor(Date.now() / 60e3), rk = `rl:${acct}:${minute}`;
    const n = await redis('INCR', rk); if (n === 1) await redis('EXPIRE', rk, 120);
    if (n > PER_MINUTE_LIMIT) return err(res, 429, 'Slow down: max 30 calls a minute per key.');

    const q = new URL(req.url, 'http://x').searchParams;
    const format = (q.get('format') || 'json').toLowerCase();
    if (!['json', 'text', 'md'].includes(format)) return err(res, 400, 'format must be json, text or md.');
    const lang = q.get('lang') || '';
    if (lang && !LANG.test(lang)) return err(res, 400, 'Bad language code (use e.g. en, es).');

    const balance = await credits(acct);
    if (balance < MIN_CREDITS) return err(res, 402, 'Out of credits. Top up at https://www.useunreel.com/api', { credits_left: balance });

    let result, url, platform, title = '';
    const job = q.get('job');
    if (job) {                                           // checking on a long video from before
      if (!/^[\w-]{6,100}$/.test(job)) return err(res, 400, 'Bad job id.');
      const meta = await redis('HGETALL', 'job:' + job);
      const m = {}; for (let i = 0; Array.isArray(meta) && i < meta.length; i += 2) m[meta[i]] = meta[i + 1];
      if (m.acct !== acct) return err(res, 404, 'Unknown job (jobs last 24 hours).');
      url = m.url; platform = m.platform;
      result = await jobStatus(job);
      if (result.job) return res.status(202).json({ status: 'processing', job, retry_after: 10 });
      if (!(await redis('DEL', 'job:' + job))) return err(res, 409, 'This job was already delivered.');
    } else {
      let u;
      try { u = new URL(String(q.get('url') || '').trim().slice(0, 1000)); } catch (_) { return err(res, 400, 'Add ?url= with a video link.'); }
      if (u.protocol !== 'https:' || u.username || u.password) return err(res, 400, 'Use a public https link.');
      url = u.href; platform = platformOf(u);

      if (platform === 'youtube') {
        const id = videoId(url);
        if (!id) return err(res, 400, 'That doesn’t look like a YouTube video link.');
        try { const y = await fromYouTube(id, lang); title = y.title; result = { language: y.language, segments: y.segments }; } catch (_) {}
      }
      if (!result) {
        result = await supadata(url, lang);
        if (result.job) result = await waitJob(result.job, 40e3);
        if (result.job) {
          await redis('HSET', 'job:' + result.job, 'acct', acct, 'url', url, 'platform', platform);
          await redis('EXPIRE', 'job:' + result.job, 86400);
          return res.status(202).json({ status: 'processing', job: result.job, retry_after: 10,
            poll: `/api/v1/transcript?job=${encodeURIComponent(result.job)}` });
        }
      }
    }

    const duration = Math.max(0, ...result.segments.map(s => s.end || s.start));
    const cost = Math.max(MIN_CREDITS, Math.ceil(duration / 60));
    const left = await addCredits(acct, -cost);
    await redis('HINCRBY', 'acct:' + acct, 'calls', 1);

    return send(req, res, {
      url, platform, title: title || null, language: result.language || null,
      duration: Math.round(duration * 10) / 10, credits_used: cost, credits_left: Math.max(0, left),
      segments: result.segments.map(s => ({ start: +s.start.toFixed(2), end: +s.end.toFixed(2), text: s.text })),
    }, format);
  } catch (e) {
    console.error('v1/transcript', e);
    return err(res, e.code && e.code >= 400 && e.code < 600 ? e.code : 500, e.code ? e.message : 'Something went wrong. You were not charged.');
  }
}
