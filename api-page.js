// /api page: live code panel (tabs, editable link, Run) + key box (free key, balance, buy).
// The key stays in this browser only (localStorage).
(function () {
  const $ = s => document.querySelector(s), K = 'unreel_api_key', API = 'https://www.useunreel.com/api/v1/transcript';
  const box = $('#kbKey'), msg = t => { $('#kbMsg').textContent = t; };
  box.value = localStorage.getItem(K) || '';
  box.addEventListener('change', () => localStorage.setItem(K, box.value.trim()));
  const key = () => box.value.trim();
  const call = async (path, opt = {}) => {
    const r = await fetch(path, { ...opt, headers: { ...(key() ? { Authorization: 'Bearer ' + key() } : {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong.');
    return j;
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /* ---------- code panel ---------- */
  const st = { tab: 'curl', link: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', format: 'md' };
  const LINK = () => `<input class="fld" id="fLink" value="${esc(st.link)}" spellcheck="false" aria-label="Video link">`;
  const FMT = () => `<select class="fld" id="fFmt" aria-label="Format">${['md', 'json', 'text'].map(f => `<option${f === st.format ? ' selected' : ''}>${f}</option>`).join('')}</select>`;
  const KEYV = '<b>unr_YOUR_KEY</b>';
  const T = {
    curl: () => `curl -G <b>"${API}"</b> \\
  --data-urlencode "url=${LINK()}" \\
  -d "format=${FMT()}" \\
  -H "Authorization: Bearer ${KEYV}"`,
    js: () => `<em>// Node 18+ or any browser</em>
<b>const</b> q = <b>new</b> URLSearchParams({
  url: "${LINK()}",
  format: "${FMT()}",
});
<b>const</b> res = <b>await</b> fetch("${API}?" + q, {
  headers: { Authorization: "Bearer " + process.env.UNREEL_KEY },
});
console.log(<b>await</b> res.text());`,
    py: () => `<b>import</b> os, requests

r = requests.get(
  "${API}",
  params={"url": "${LINK()}", "format": "${FMT()}"},
  headers={"Authorization": "Bearer " + os.environ["UNREEL_KEY"]},
)
print(r.text)`,
    agent: () => `<em># Paste this into your AI agent's instructions</em>

To read a video, call:
<b>GET</b> ${API}?url=&lt;link&gt;&amp;format=${FMT()}
Header: Authorization: Bearer ${KEYV}

You get every line with its timestamp, e.g.
[0:04] All right, so here we are...

<em># Try a link:</em> ${LINK()}`,
  };
  const plain = () => { const d = document.createElement('div'); d.innerHTML = T[st.tab]();
    d.querySelectorAll('input,select').forEach(e => e.replaceWith(e.value)); return d.textContent; };
  function render() {
    $('#code').innerHTML = T[st.tab]();
    $('#fLink').addEventListener('input', e => { st.link = e.target.value; });
    $('#fFmt').addEventListener('change', e => { st.format = e.target.value; });
  }
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    st.tab = b.dataset.t; render();
  });
  render();

  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(plain()); $('#copy span').textContent = 'Copied'; setTimeout(() => { $('#copy span').textContent = 'Copy'; }, 1400); } catch (_) {}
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
      show('Sample response · get a free key to run it for real', SAMPLE[st.format]);
      return;
    }
    btn.disabled = true; btn.textContent = 'Running…'; show('Response', 'Working on it…');
    try {
      const r = await fetch(API.replace('https://www.useunreel.com', '') + '?' + new URLSearchParams({ url: st.link.trim(), format: st.format }),
        { headers: { Authorization: 'Bearer ' + key() } });
      const t = await r.text();
      let body = t; try { body = JSON.stringify(JSON.parse(t), null, 2); } catch (_) {}
      const left = r.headers.get('X-Credits-Left');
      show(`${r.status} ${r.ok ? 'OK' : ''}${left ? ' · ' + left + ' credits left' : ''}`, body);
    } catch (e) { show('Error', e.message); }
    btn.disabled = false; btn.textContent = 'Run';
  };

  /* ---------- key box ---------- */
  if (new URLSearchParams(location.search).get('paid')) msg('Payment done. Your credits show up in a few seconds. Tap “Check balance”.');

  async function newKey(btn) {
    if (key() && !confirm('Make a new key? Your current one keeps working.')) return;
    btn.disabled = true;
    try {
      const r = await fetch('/api/v1/account?a=new', { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      box.value = j.key; localStorage.setItem(K, j.key);
      try { await navigator.clipboard.writeText(j.key); } catch (_) {}
      msg(`Your key is copied. ${j.credits} free credits. Save it somewhere safe: we can’t show it again. Now hit Run above.`);
    } catch (err) { msg(err.message); }
    btn.disabled = false;
  }
  $('#kbNew').onclick = e => newKey(e.target);
  $('#heroKey').onclick = e => { $('#key').scrollIntoView({ behavior: 'smooth' }); newKey(e.target); };

  $('#kbBal').onclick = async e => {
    if (!key()) return msg('Paste your key first, or get a free one.');
    e.target.disabled = true;
    try { const j = await call('/api/v1/account'); msg(`${j.credits.toLocaleString()} credits left · ${j.calls} calls so far.`); }
    catch (err) { msg(err.message); }
    e.target.disabled = false;
  };
  $('#kbBuy').onclick = async e => {
    if (!key()) return msg('Get a free key first, then add credits to it.');
    e.target.disabled = true;
    try { const j = await call('/api/v1/account?a=buy&packs=1', { method: 'POST' }); location.href = j.url; }
    catch (err) { msg(err.message); e.target.disabled = false; }
  };
})();
