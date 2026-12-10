// Stripe webhook: when a checkout is paid, add the credits to that API key.
// Stripe → Developers → Webhooks → endpoint https://www.useunreel.com/api/stripe,
// event "checkout.session.completed". Put its signing secret in STRIPE_WEBHOOK_SECRET.

export const config = { api: { bodyParser: false } };

import crypto from 'node:crypto';
import { redis, dbReady, addCredits } from './_db.js';

function validSig(raw, header, secret) {
  const parts = Object.fromEntries(String(header || '').split(',').map(p => p.split('=')).filter(p => p.length === 2 && p[0] !== 'v1'));
  const sigs = String(header || '').split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  const t = +parts.t;
  if (!t || Math.abs(Date.now() / 1000 - t) > 600 || !sigs.length) return false;
  const want = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  return sigs.some(s => s.length === want.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !dbReady()) return res.status(503).end();

  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 512 * 1024) return res.status(413).end(); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!validSig(raw, req.headers['stripe-signature'], secret)) return res.status(400).json({ error: 'bad signature' });

  try {
    const ev = JSON.parse(raw);
    const s = ev.data?.object || {};
    if (ev.type === 'checkout.session.completed' && s.payment_status === 'paid' && /^[a-f0-9]{64}$/.test(s.metadata?.acct || '')) {
      const n = parseInt(s.metadata.credits, 10);
      // each payment counts once, even if Stripe sends the event twice
      if (n > 0 && await redis('SET', 'paid:' + s.id, '1', 'NX', 'EX', 60 * 86400) === 'OK') {
        await addCredits(s.metadata.acct, n);
        await redis('HINCRBY', 'acct:' + s.metadata.acct, 'paid_cents', s.amount_total || 0);
      }
    }
    return res.status(200).json({ received: true });
  } catch (e) {
    console.error('stripe webhook', e);
    return res.status(500).end();       // Stripe retries
  }
}
