# Security

## Reporting a problem

Please **don't open a public issue** for security problems.
Use GitHub's private report instead: **Security → Report a vulnerability** on this repo.
You'll get an answer as soon as possible.

## How Unreel is protected

- **Your video never leaves your device.** Screenshots are made in the browser. Only the audio is sent, and only for the automatic transcript.
- **No secrets in the browser.** API keys (Groq, Supadata, PostHog) live in Vercel environment variables and are only used on the server.
- **The API only answers Unreel's own pages**, and every visitor is rate-limited per hour (`api/_guard.js`). The real spending caps are set at Groq and Supadata.
- **Fixed inputs only.** Language codes, YouTube ids and TikTok links are checked against strict patterns before the server uses them, so the server can't be pointed at other sites (no SSRF) and nothing a visitor sends ends up in a query.
- **Upload size is capped** while the audio is still arriving, not after.
- **Admin page:** password checked in constant time, slowed down and locked after 5 wrong tries, signed HttpOnly + Secure + SameSite=Strict session cookie (12 h), fixed read-only queries, strict Content-Security-Policy, never indexed.
- **Headers on every page:** HSTS, `nosniff`, no framing by other sites, a strict referrer policy and no camera / microphone / location access.
- **Untrusted text is shown as text.** Titles, transcripts and stats are written with `textContent`, never as HTML.

## Keeping it safe

- Use a long, random `ADMIN_PASSWORD` and rotate keys if one ever leaks.
- Turn on two-factor authentication on GitHub, Vercel, Groq and PostHog.
- Set a monthly spend limit at Groq and Supadata.
