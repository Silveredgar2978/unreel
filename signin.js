// /signin: one form, two modes (sign in / sign up). ?mode=signup opens sign up. Goes to /dashboard after.
(function () {
  const $ = s => document.querySelector(s);
  const q = new URLSearchParams(location.search);
  let up = q.get('mode') === 'signup' || q.get('next') === 'keys';     // "Get your free API key" = new people → sign up
  const next = '/dashboard' + (q.get('next') === 'keys' ? '?new=1' : '');

  function mode() {
    $('#ttl').textContent = up ? 'Create your account' : 'Welcome back';
    $('#go').textContent = up ? 'Sign up' : 'Sign in';
    $('#alt').innerHTML = up ? 'Already have an account? <a href="#" id="sw">Sign in</a>' : 'Don’t have an account? <a href="#" id="sw">Sign up</a>';
    $('#perk').classList.toggle('hidden', !up); $('#fine').classList.toggle('hidden', !up); $('#forgot').classList.toggle('hidden', up);
    $('#pw').autocomplete = up ? 'new-password' : 'current-password';
    $('#err').classList.add('hidden');
    $('#sw').onclick = e => { e.preventDefault(); up = !up; mode(); };
  }
  mode();

  // already signed in → straight to the dashboard
  fetch('/api/v1/account?a=me').then(r => { if (r.ok) location.replace(next); }).catch(() => {});

  $('#eye').onclick = () => { const p = $('#pw'); p.type = p.type === 'password' ? 'text' : 'password'; };
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const err = t => { $('#err').textContent = t; $('#err').classList.remove('hidden'); };
    const email = $('#em').value.trim(), password = $('#pw').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return err('Enter a valid email.');
    if (password.length < 8) return err('Password needs at least 8 characters.');
    $('#go').disabled = true;
    try {
      const r = await fetch('/api/v1/account?a=' + (up ? 'signup' : 'login'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      location.href = next;
    } catch (x) { err(x.message); $('#go').disabled = false; }
  };
})();
