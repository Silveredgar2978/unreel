// /api page: live code panel (platform tabs, language picker, editable fields, Run) + sign-in aware buttons.
(function () {
  const $ = s => document.querySelector(s), API = 'https://www.useunreel.com/api/v1/transcript';
  const key = () => localStorage.getItem('unreel_api_key') || '';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const toast = t => { const d = document.createElement('div'); d.className = 'toastx'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 1500); };

  // signed in? then every "Get your free API key" button goes straight to the dashboard
  fetch('/api/v1/account?a=me', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).then(me => {
    if (!me) return;
    document.querySelectorAll('[data-cta]').forEach(a => { a.href = '/dashboard'; if (a.classList.contains('pill')) a.textContent = 'Dashboard'; });
  }).catch(() => {});

  /* ---------- code panel ---------- */
  const LINKS = { youtube: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', tiktok: 'https://www.tiktok.com/@user/video/7300000000000000000',
    instagram: 'https://www.instagram.com/reel/ABC123xyz/', x: 'https://x.com/user/status/1800000000000000000' };
  const st = { plat: 'youtube', tab: 'js', link: LINKS.youtube, format: 'md', lang: '' };
  const LINK = () => `<input class="fld" id="fLink" value="${esc(st.link)}" spellcheck="false" aria-label="Video link">`;
  const FMT = () => `<select class="fld" id="fFmt" aria-label="Format">${['md', 'json', 'text'].map(f => `<option${f === st.format ? ' selected' : ''}>${f}</option>`).join('')}</select>`;
  const LNG = () => `<select class="fld" id="fLng" aria-label="Language">${['', 'en', 'es', 'pt', 'fr', 'de'].map(l => `<option value="${l}"${l === st.lang ? ' selected' : ''}>${l || 'auto'}</option>`).join('')}</select>`;
  const KEYV = '<b>unr_YOUR_KEY</b>';
  const T = {
    curl: () => `curl -G <b>"${API}"</b> \\
  --data-urlencode "url=${LINK()}" \\
  -d "lang=${LNG()}" \\
  -d "format=${FMT()}" \\
  -H "Authorization: Bearer ${KEYV}"`,
    js: () => `<b>const</b> q = <b>new</b> URLSearchParams({
  url: "${LINK()}",
  lang: "${LNG()}",
  format: "${FMT()}",
});
<b>const</b> res = <b>await</b> fetch("${API}?" + q, {
  headers: { Authorization: "Bearer " + process.env.UNREEL_KEY },
});
console.log(<b>await</b> res.text());`,
    py: () => `<b>import</b> os, requests

r = requests.get(
  "${API}",
  params={
    "url": "${LINK()}",
    "lang": "${LNG()}",
    "format": "${FMT()}",
  },
  headers={"Authorization": "Bearer " + os.environ["UNREEL_KEY"]},
)
print(r.text)`,
    agent: () => `<em># Paste this into your AI agent's instructions</em>

To read a video, call:
<b>GET</b> ${API}?url=&lt;link&gt;&amp;format=${FMT()}
Header: Authorization: Bearer ${KEYV}

<em># Try a link:</em> ${LINK()}`,
  };
  const plain = () => { const d = document.createElement('div'); d.innerHTML = T[st.tab]();
    d.querySelectorAll('input,select').forEach(e => e.replaceWith(e.tagName === 'SELECT' && !e.value ? '' : e.value)); return d.textContent; };
  function render() {
    $('#code').innerHTML = T[st.tab]();
    $('#fLink').addEventListener('input', e => { st.link = e.target.value; });
    $('#fFmt').addEventListener('change', e => { st.format = e.target.value; });
    const l = $('#fLng'); if (l) l.addEventListener('change', e => { st.lang = e.target.value; });
  }
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    st.plat = b.dataset.p; st.link = LINKS[st.plat]; render(); $('#out').classList.add('hidden');
  });
  $('#lang').onchange = e => { st.tab = e.target.value; render(); };
  render();

  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(plain()); toast('Copied'); } catch (_) {}
  };

  const SAMPLE = {
    md: `# Me at the zoo\n\nSource: https://www.youtube.com/watch?v=jNQXAC9IVRw\nLanguage: en · Length: 0:19\n\n[0:01] All right, so here we are, in front of the elephants\n[0:05] the cool thing about these guys is that they have really...\n[0:09] really really long trunks\n[0:12] and that's cool\n[0:15] and that's pretty much all there is to say`,
    json: JSON.stringify({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', platform: 'youtube', title: 'Me at the zoo', language: 'en', duration: 19, credits_used: 3, credits_left: 27,
      segments: [{ start: 1.2, end: 5.3, text: 'All right, so here we are, in front of the elephants' }, { start: 5.3, end: 9.1, text: 'the cool thing about these guys is that they have really...' }, { start: 9.1, end: 12.4, text: 'really really long trunks' }], text: 'All right, so here we are…' }, null, 2),
    text: `[0:01] All right, so here we are, in front of the elephants\n[0:05] the cool thing about these guys is that they have really...\n[0:09] really really long trunks\n[0:12] and that's cool`,
  };
  const show = (label, text) => { $('#out').classList.remove('hidden'); $('#outLbl').textContent = label; $('#outPre').textContent = text; };

  $('#run').onclick = async () => {
    const btn = $('#run');
    if (!key()) {
      show('Sample answer · sign up free to run your own link', SAMPLE[st.format]);
      return;
    }
    btn.disabled = true; btn.textContent = 'Running…'; show('Response', 'Working on it…');
    try {
      const r = await fetch(API.replace('https://www.useunreel.com', '') + '?' + new URLSearchParams({ url: st.link.trim(), format: st.format, ...(st.lang ? { lang: st.lang } : {}) }),
        { headers: { Authorization: 'Bearer ' + key() } });
      const t = await r.text();
      let body = t; try { body = JSON.stringify(JSON.parse(t), null, 2); } catch (_) {}
      const left = r.headers.get('X-Credits-Left');
      show(`${r.status} ${r.ok ? 'OK' : ''}${left ? ' · ' + left + ' credits left' : ''}`, body);
    } catch (e) { show('Error', e.message); }
    btn.disabled = false; btn.textContent = 'Run';
  };

})();
