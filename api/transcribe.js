// POST raw WAV audio (≤ ~4 MB) → Groq Whisper → { text, segments:[{start,end,text}] }
// Key: GROQ_API_KEY env var on Vercel, or the user's own key in the "x-groq-key" header.

export const config = { api: { bodyParser: false } };

// Abuse guard (only when using our key): requests must come from Unreel's own pages, and each
// visitor gets at most 60 two-minute parts per hour (about 2 hours of audio). Kept in memory, so it's
// per server instance: a cheap speed bump, not a hard wall. Our own key's real ceiling is Groq's spend limit.
const PARTS_PER_HOUR = 60, MAX_BYTES = 4.4 * 1024 * 1024;
const hits = new Map();
function allowed(req) {
  const from = req.headers.origin || req.headers.referer || '';
  if (!/^https:\/\/((www\.)?useunreel\.com|[\w-]+\.vercel\.app)(\/|$)|^http:\/\/localhost(:\d+)?(\/|$)/.test(from)) return 'origin';
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown', now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (list.length >= PARTS_PER_HOUR) return 'rate';
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < 3600e3)) hits.delete(k);
  return '';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const own = req.headers['x-groq-key'];
  const key = own || process.env.GROQ_API_KEY;
  if (!own) {
    const why = allowed(req);
    if (why === 'origin') return res.status(403).json({ error: 'Transcription only works from useunreel.com.' });
    if (why === 'rate') return res.status(429).json({ error: 'You’ve hit the hourly transcription limit (about 2 hours of audio). Try again in a bit, or add your own Groq key in More options.' });
  }
  if (!key) return res.status(500).json({ error: 'No Groq API key set. Add GROQ_API_KEY in Vercel → Settings → Environment Variables, or paste your own key under Advanced.' });

  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const audio = Buffer.concat(chunks);
    if (!audio.length) return res.status(400).json({ error: 'No audio received.' });
    if (audio.length > MAX_BYTES) return res.status(413).json({ error: 'Audio part too large.' });

    const lang = new URL(req.url, 'http://x').searchParams.get('lang');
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
    return res.status(500).json({ error: 'Transcription error: ' + e.message });
  }
}
