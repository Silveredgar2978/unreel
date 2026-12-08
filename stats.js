/* Unreel — anonymous usage stats (PostHog), loaded on every page.
   Counts pages and what people do. Never sends the video, the link, the transcript or anything personal.
   No cookies: each visit is anonymous.

   Hide your own visits: open any page once with ?me=1 (for example useunreel.com/?me=1).
   This browser then stops sending PostHog and Vercel stats. Undo with ?me=0. */
(function () {
  const PH_KEY = 'phc_v97Tcg255y5yMDzfUB8UfbamkNkGnsKSvHpbyP9GSg25';   // PostHog project key. Empty = stats off.
  const PH_HOST = 'https://us.i.posthog.com';
  const ME = 'unreel_me';

  try {
    const me = new URLSearchParams(location.search).get('me');
    if (me === '1') { localStorage.setItem(ME, '1'); localStorage.setItem('va-disable', 'true'); }
    if (me === '0') { localStorage.removeItem(ME); localStorage.removeItem('va-disable'); }
    if (me === '1' || me === '0') {
      const u = new URL(location.href); u.searchParams.delete('me');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
      const show = () => alertMe(me === '1');
      if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
    }
  } catch (_) {}

  const isMe = () => { try { return localStorage.getItem(ME) === '1'; } catch (_) { return false; } };
  const off = !PH_KEY || isMe();
  const queue = [];

  // small note at the bottom so you know it worked (no browser pop-ups)
  function alertMe(on) {
    const d = document.createElement('div');
    d.textContent = on ? 'Stats off for this browser. Your visits won’t count.' : 'Stats back on for this browser.';
    d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;background:#fff;color:#000;font:600 14px Inter,system-ui,sans-serif;padding:10px 16px;border-radius:10px';
    document.body.appendChild(d); setTimeout(() => d.remove(), 3500);
  }

  window.track = function (event, props) {
    if (off) return;
    if (window.posthog && window.posthog.__loaded) window.posthog.capture(event, props || {});
    else queue.push([event, props]);
  };

  // something went wrong: count it with a short message (no personal data in our error texts)
  window.trackError = function (where, msg) {
    window.track('error', { where: String(where), msg: String(msg || '').slice(0, 140) });
  };
  window.addEventListener('error', e => { if (e.filename && e.filename.startsWith(location.origin)) window.trackError('js', e.message); });

  if (off) return;
  const s = document.createElement('script');
  s.async = true; s.src = PH_HOST.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
  s.onload = () => {
    window.posthog.init(PH_KEY, {
      api_host: PH_HOST, persistence: 'memory', person_profiles: 'never',
      autocapture: false, capture_pageview: true, capture_pageleave: true, disable_session_recording: true, ip: false,
      loaded: () => queue.splice(0).forEach(([e, p]) => window.posthog.capture(e, p || {})),
    });
  };
  document.head.appendChild(s);
})();
