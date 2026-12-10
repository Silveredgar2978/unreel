// /dashboard: balance, API keys (create / delete), buy credits with Stripe. Needs the sign-in cookie.
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const toast = t => { const d = document.createElement('div'); d.className = 'toastx'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); };
  const api = async (a, body) => {
    const r = await fetch('/api/v1/account?a=' + a, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && a === 'me') { location.replace('/signin'); throw new Error('signed out'); }
    if (!r.ok) throw new Error(j.error || 'Something went wrong.');
    return j;
  };
  const ago = t => { if (!t) return 'Never'; const s = (Date.now() - t) / 1000;
    return s < 60 ? 'Just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' days ago'; };

  let me = null, pack = 1;
  async function load() {
    me = await api('me');
    $('#dash').classList.remove('hidden');
    $('#hi').textContent = 'Signed in as ' + me.email;
    $('#cr').textContent = me.credits.toLocaleString();
    $('#mins').textContent = me.credits.toLocaleString();
    $('#calls').textContent = me.calls.toLocaleString();
    $('#kl').innerHTML = me.keys.map(k => `<tr><td>${esc(k.name)}</td><td><code>${esc(k.hint)}</code></td><td>${ago(k.used)}</td><td style="text-align:right"><button class="del" data-id="${k.id}">Delete</button></td></tr>`).join('');
    $('#noKeys').classList.toggle('hidden', me.keys.length > 0);
    $('#kl').closest('table').classList.toggle('hidden', !me.keys.length);
    $('#packs').innerHTML = me.packs.map(p => `<label><input type="radio" name="pk" value="${p}"${p === pack ? ' checked' : ''}><b>${(p * 1000).toLocaleString()}</b><span>credits · $${p * 10}</span></label>`).join('');
    document.querySelectorAll('[name=pk]').forEach(i => i.onchange = () => { pack = +i.value; });
    document.querySelectorAll('.del').forEach(b => b.onclick = async () => {
      if (!confirm('Delete this key? Apps using it will stop working.')) return;
      try { await api('delkey', { id: b.dataset.id }); toast('Key deleted'); load(); } catch (e) { toast(e.message); }
    });
  }
  $('#qs').innerHTML = `curl -G <b>"https://www.useunreel.com/api/v1/transcript"</b> \\
  --data-urlencode "url=https://youtu.be/jNQXAC9IVRw" \\
  -d "format=md" \\
  -H "Authorization: Bearer <b>YOUR_KEY</b>"`;

  const open = id => $(id).classList.remove('hidden'), close = id => $(id).classList.add('hidden');
  $('#newKey').onclick = () => { $('#kn').value = ''; open('#mk'); $('#kn').focus(); };
  $('#mkNo').onclick = () => close('#mk');
  $('#mkGo').onclick = async () => {
    $('#mkGo').disabled = true;
    try {
      const j = await api('newkey', { name: $('#kn').value || 'My key' });
      close('#mk'); $('#theKey').textContent = j.key; open('#show');
      localStorage.setItem('unreel_api_key', j.key);             // lets "Run" on the /api page use it
      load();
    } catch (e) { toast(e.message); }
    $('#mkGo').disabled = false;
  };
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText($('#theKey').textContent); toast('Copied'); } catch (_) {} };
  $('#done').onclick = () => close('#show');
  $('#buy').onclick = async () => {
    $('#buy').disabled = true;
    try { const j = await api('buy', { packs: pack }); location.href = j.url; }
    catch (e) { toast(e.message); $('#buy').disabled = false; }
  };
  $('#out').onclick = async () => { try { await api('logout', {}); } catch (_) {} localStorage.removeItem('unreel_api_key'); location.href = '/api'; };

  const q = new URLSearchParams(location.search);
  load().then(() => {
    if (q.get('paid')) toast('Payment done. Credits can take a few seconds to show.');
    if (q.get('new') && me && !me.keys.length) $('#newKey').click();
    if (q.get('paid') || q.get('new')) history.replaceState(null, '', '/dashboard');
  }).catch(() => {});
})();
