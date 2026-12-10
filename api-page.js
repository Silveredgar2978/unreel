// /api page: make a free key, check the balance, buy credits. The key stays in this browser only.
(function () {
  const $ = s => document.querySelector(s), K = 'unreel_api_key';
  const box = $('#kbKey'), msg = t => { $('#kbMsg').textContent = t; };
  box.value = localStorage.getItem(K) || '';
  box.addEventListener('change', () => localStorage.setItem(K, box.value.trim()));
  const key = () => box.value.trim();
  const call = async (path, opt = {}) => {
    const r = await fetch(path, { ...opt, headers: { ...(opt.headers || {}), ...(key() ? { Authorization: 'Bearer ' + key() } : {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong.');
    return j;
  };
  const busy = (b, on) => { b.disabled = on; };

  if (new URLSearchParams(location.search).get('paid')) msg('Payment done. Your credits show up in a few seconds. Tap “Check balance”.');

  $('#kbNew').onclick = async e => {
    if (key() && !confirm('Make a new key? Your current one keeps working.')) return;
    busy(e.target, true);
    try {
      const j = await call('/api/v1/account?a=new', { method: 'POST'});
      box.value = j.key; localStorage.setItem(K, j.key);
      box.select(); try { await navigator.clipboard.writeText(j.key); } catch (_) {}
      msg(`Your key is copied. ${j.credits} free credits. Save it somewhere safe: we can’t show it again.`);
    } catch (err) { msg(err.message); }
    busy(e.target, false);
  };
  $('#kbBal').onclick = async e => {
    if (!key()) return msg('Paste your key first, or get a free one.');
    busy(e.target, true);
    try { const j = await call('/api/v1/account'); msg(`${j.credits.toLocaleString()} credits left · ${j.calls} calls so far.`); }
    catch (err) { msg(err.message); }
    busy(e.target, false);
  };
  $('#kbBuy').onclick = async e => {
    if (!key()) return msg('Get a free key first, then add credits to it.');
    busy(e.target, true);
    try { const j = await call('/api/v1/account?a=buy&packs=1', { method: 'POST' }); location.href = j.url; }
    catch (err) { msg(err.message); busy(e.target, false); }
  };
})();
