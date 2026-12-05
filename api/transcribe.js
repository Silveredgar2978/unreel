// POST raw WAV audio (≤ ~4 MB) → Groq Whisper → { text, segments:[{start,end,text}] }
// Key: GROQ_API_KEY env var on Vercel, or the user's own key in the "x-groq-key" header.

export const config = { api: { bodyParser: false } };

import { fromSite, rateOk, baseHeaders, LANG } from './_guard.js';

// Abuse guard (only when using our key): requests must come from Unreel's own pages, and each
// visitor gets at most 60 two-minute parts per hour (about 2 hours of audio).
// Our own key's real ceiling is the spend limit set at Groq.
const PARTS_PER_HOUR = 60, MAX_BYTES = 4.4 * 1024 * 1024;

export default async function handler(req, res) {
  baseHeaders(res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (+(req.headers['content-length'] || 0) > MAX_BYTES) return res.status(413).json({ error: 'Audio part too large.' });

  const own = req.headers['x-groq-key'];
  if (own && !/^gsk_[A-Za-z0-9]{20,200}$/.test(own)) return res.status(400).json({ error: 'That Groq key doesn’t look right. It starts with gsk_.' });
  const key = own || process.env.GROQ_API_KEY;
  if (!own) {
    if (!fromSite(req)) return res.status(403).json({ error: 'Transcription only works from useunreel.com.' });
    if (!rateOk(req, 'transcribe', PARTS_PER_HOUR)) return res.status(429).json({ error: 'You’ve hit the hourly transcription limit (about 2 hours of audio). Try again in a bit, or add your own Groq key in More options.' });
  }
  if (!key) return res.status(500).json({ error: 'No Groq API key set. Add GROQ_API_KEY in Vercel → Settings → Environment Variables, or paste your own key under Advanced.' });

  try {
    const chunks = []; let size = 0;
    for await (const c of req) {                       // stop reading as soon as it's too big
      size += c.length;
      if (size > MAX_BYTES) return res.status(413).json({ error: 'Audio part too large.' });
      chunks.push(c);
    }
    const audio = Buffer.concat(chunks);
    if (!audio.length) return res.status(400).json({ error: 'No audio received.' });
    if (audio.length > MAX_BYTES) return res.status(413).json({ error: 'Audio part too large.' });

    const lang = new URL(req.url, 'http://x').searchParams.get('lang');
    if (lang && !LANG.test(lang)) return res.status(400).json({ error: 'Bad language code.' });
    const form = new FormData();
    form.append('file', new Blob([audio], { type: 'audio/wav' }), 'audio.wav');
    form.append('model', process.env.WHISPER_MODEL || 'whisper-large-v3-turbo');
    form.append('response_format', 'verbose_json');
    form.append('temperature', '0');
    if (lang) form.append('language', lang);

    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: j?.error?.message || `Transcription failed (${r.status}).` });

    return res.status(200).json({
      text: j.text || '',
      segments: (j.segments || []).map(s => ({ start: s.start, end: s.end, text: s.text })),
    });
  } catch (e) {
    console.error('transcribe', e);
    return res.status(500).json({ error: 'Transcription error. Please try again.' });
  }
}
