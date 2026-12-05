/* Hero background: a quiet grid of video frames. The cursor works like a scrubber:
   frames near it light up, lift toward it, and the one under it gets "captured"
   (corner brackets snap in and fade). Pauses itself once a video is loaded or
   Unreel is working, when the hero is off screen, and when nothing is moving. */
(() => {
  const cv = document.getElementById('heroBg');
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = matchMedia('(hover: none)').matches;

  // layout (CSS px)
  const FW = 84, FH = 47, GX = 30, GY = 40, R = 230;     // frame size, gaps, reach of the cursor
  let W = 0, H = 0, dpr = 1, cols = 0, frames = [], ox = 0, oy = 0, text = [];

  // motion state
  const ptr = { x: -1e4, y: -1e4, on: false };            // where the mouse is
  const sm = { x: -1e4, y: -1e4 };                         // smoothed (the "glass")
  let fade = 0, fadeTo = 1, raf = 0, last = 0, visible = true, lastCell = -1, lastCap = 0, rec = false, recSig = '', FADE = 90;
  const caps = [];                                         // captures: {i, t}

  const tc = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; };
  const ease = t => 1 - Math.pow(1 - t, 3);

  // While a link video records, the grid fills the black screen around the player and the panel
  function recZones() {
    const z = [];
    ['#ytWrap', '#recPanel'].forEach(sel => {
      const el = document.querySelector(sel); if (!el) return;
      const q = el.getBoundingClientRect();
      z.push({ l: q.left - 28, r: q.right + 28, t: q.top - 28, b: q.bottom + 28 });
    });
    return z;
  }
  function layout() {
    const tool = document.getElementById('tool');
    const r = tool ? tool.getBoundingClientRect() : null;
    if (rec) {
      text = recZones(); recSig = JSON.stringify(text); FADE = 140;
      W = document.documentElement.clientWidth; H = innerHeight;
      return build();
    }
    FADE = 90;
    // the text itself stays clear: one box per line of the headline and the paragraph under it
    text = [];
    document.querySelectorAll('.hero h1, .hero p').forEach(el => {
      const rg = document.createRange(); rg.selectNodeContents(el);
      for (const q of rg.getClientRects()) if (q.width > 2) text.push({ l: q.left - 14, r: q.right + 14, t: q.top + scrollY - 8, b: q.bottom + scrollY + 8 });
    });
    W = document.documentElement.clientWidth;
    H = Math.round(r ? r.top + scrollY + 220 : innerHeight);
    build();
  }
  function build() {
    dpr = Math.min(2, devicePixelRatio || 1);
    cv.style.height = H + 'px';
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const cw = FW + GX, ch = FH + GY;
    cols = Math.ceil(W / cw) + 1;
    const rows = Math.ceil(H / ch) + 1;
    ox = (W - (cols * cw - GX)) / 2; oy = 18;
    frames = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const fx = ox + x * cw, fy = oy + y * ch;
      // frames fade out as they get close to the words
      let d = 1e9;
      for (const z of text) {
        const gx = Math.max(0, z.l - (fx + FW), fx - z.r), gy = Math.max(0, z.t - (fy + FH + 14), fy - z.b);
        d = Math.min(d, Math.hypot(gx, gy));
      }
      const q = Math.min(1, d / FADE), k = q * q * (3 - 2 * q);   // touching the words: hidden; further away: full
      frames.push({ x: fx, y: fy, k, v: 0, label: hash(i) % 3 === 0, tc: tc(i * 2 % 3600) });
    }
    draw(0);
  }

  function cellAt(px, py) {
    const cw = FW + GX, ch = FH + GY;
    const cx = Math.floor((px - ox + GX / 2) / cw), cy = Math.floor((py - oy + GY / 2) / ch);
    if (cx < 0 || cy < 0 || cx >= cols) return -1;
    const i = cy * cols + cx;
    return i < frames.length ? i : -1;
  }

  function draw(dt) {
    const k = 1 - Math.exp(-dt * 9);                       // time-based smoothing
    if (ptr.on) { sm.x += (ptr.x - sm.x) * k; sm.y += (ptr.y - sm.y) * k; }
    fade += (fadeTo - fade) * (1 - Math.exp(-dt * 4));
    if (Math.abs(fadeTo - fade) < 0.004) fade = fadeTo;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (fade <= 0) return false;
    ctx.lineWidth = 1;
    ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'top';
    const now = performance.now();
    let busy = Math.abs(fadeTo - fade) > 0;

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i], cx = f.x + FW / 2, cy = f.y + FH / 2;
      if (f.k < 0.01) continue;
      let t = 0;
      if (ptr.on) {
        const d = Math.hypot(sm.x - cx, sm.y - cy);
        if (d < R) { t = 1 - d / R; t = t * t * (3 - 2 * t); }
      }
      f.v += (t - f.v) * (1 - Math.exp(-dt * 7));
      if (Math.abs(t - f.v) > 0.002) busy = true;
      const v = f.v;
      const a = (0.045 + v * 0.2) * fade * f.k;

      // lift + lean toward the cursor (fake depth)
      const s = 1 + v * 0.07;
      const dx = (sm.x - cx) * v * 0.05, dy = (sm.y - cy) * v * 0.05;
      const sk = v ? Math.max(-1, Math.min(1, (sm.x - cx) / R)) * v * 0.06 : 0;
      ctx.setTransform(dpr * s, 0, dpr * sk, dpr * s, dpr * (cx + dx), dpr * (cy + dy));

      if (v > 0.02) { ctx.fillStyle = `rgba(255,255,255,${0.028 * v * fade * f.k})`; rr(-FW / 2, -FH / 2, FW, FH, 5); ctx.fill(); }
      ctx.strokeStyle = `rgba(255,255,255,${a})`;
      rr(-FW / 2 + 0.5, -FH / 2 + 0.5, FW - 1, FH - 1, 5); ctx.stroke();
      if (f.label || v > 0.35) {
        ctx.fillStyle = `rgba(255,255,255,${((f.label ? 0.07 : 0) + v * 0.3) * fade * f.k})`;
        ctx.fillText(f.tc, -FW / 2, FH / 2 + 7);
      }
    }

    // captures: brackets snap onto the corners, then fade
    for (let c = caps.length - 1; c >= 0; c--) {
      const cap = caps[c], p = (now - cap.t) / 700;
      if (p >= 1) { caps.splice(c, 1); continue; }
      busy = true;
      const f = frames[cap.i]; if (!f) continue;
      const v = f.v, s = 1 + v * 0.07, cx = f.x + FW / 2, cy = f.y + FH / 2;
      const dx = (sm.x - cx) * v * 0.05, dy = (sm.y - cy) * v * 0.05;
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cx + dx), dpr * (cy + dy));
      const inP = Math.min(1, p / 0.22), off = 9 * (1 - ease(inP));
      const al = (p < 0.22 ? 0.6 : 0.6 * (1 - (p - 0.22) / 0.78)) * fade * f.k;
      ctx.strokeStyle = `rgba(255,255,255,${al})`; ctx.lineWidth = 1.5;
      const L = 9, x0 = -FW / 2 - 4 - off, y0 = -FH / 2 - 4 - off, x1 = FW / 2 + 4 + off, y1 = FH / 2 + 4 + off;
      ctx.beginPath();
      ctx.moveTo(x0, y0 + L); ctx.lineTo(x0, y0); ctx.lineTo(x0 + L, y0);
      ctx.moveTo(x1 - L, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + L);
      ctx.moveTo(x1, y1 - L); ctx.lineTo(x1, y1); ctx.lineTo(x1 - L, y1);
      ctx.moveTo(x0 + L, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - L);
      ctx.stroke(); ctx.lineWidth = 1;
      if (p < 0.4) { ctx.fillStyle = `rgba(255,255,255,${0.05 * (1 - p / 0.4) * fade * f.k})`; rr(-FW / 2, -FH / 2, FW, FH, 5); ctx.fill(); }
    }
    if (ptr.on && (Math.abs(ptr.x - sm.x) > 0.3 || Math.abs(ptr.y - sm.y) > 0.3)) busy = true;
    return busy;
  }
  function rr(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }

  function loop(t) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016; last = t;
    // capture the frame under the (smoothed) cursor when it changes
    if (ptr.on) {
      const i = cellAt(sm.x, sm.y);
      if (i !== lastCell) { lastCell = i; if (i >= 0 && frames[i].k > 0.3 && t - lastCap > 110) { caps.push({ i, t: performance.now() }); lastCap = t; if (caps.length > 6) caps.shift(); } }
    }
    const more = draw(dt);
    raf = more && visible ? requestAnimationFrame(loop) : 0;
    if (!raf) last = 0;
  }
  function wake() { if (!raf && visible && !still) raf = requestAnimationFrame(loop); }

  // pause once a video is in, or Unreel is working, or the recording view is up
  function quiet() {
    if (rec) return false;
    try { return typeof S !== 'undefined' && (S.busy || (typeof hasVideo === 'function' && hasVideo())); }
    catch (_) { return false; }
  }
  function sync() {
    const r = document.body.classList.contains('recording');
    if (r !== rec) {                                       // switch between the hero and the recording screen
      rec = r; cv.classList.toggle('rec', r); caps.length = 0; lastCell = -1;
      fade = 0; layout(); fadeTo = quiet() ? 0 : 1;
      if (still || touch) { fade = fadeTo; draw(0); } else wake();   // reduced motion: draw it once, still
      return;
    }
    if (rec && JSON.stringify(recZones()) !== recSig) { layout(); wake(); }
    const want = quiet() ? 0 : 1;
    if (want !== fadeTo) { fadeTo = want; if (still) { fade = want; draw(0); } else wake(); }
  }

  if (!still && !touch) {
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const r = cv.getBoundingClientRect();
      ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top;
      if (!ptr.on) { sm.x = ptr.x; sm.y = ptr.y; }
      ptr.on = ptr.y < H + 40 && fadeTo > 0;
      wake();
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', () => { ptr.on = false; wake(); });
    addEventListener('blur', () => { ptr.on = false; wake(); });
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(cv);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; last = 0; } else wake(); });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 120); });
  setInterval(sync, 400);

  // Each real screenshot "captures" a frame on the grid
  window.unreelBgCapture = () => {
    if (fadeTo === 0 || still) return;
    const ok = []; frames.forEach((f, i) => { if (f.k > 0.7) ok.push(i); });
    if (!ok.length) return;
    caps.push({ i: ok[Math.floor(Math.random() * ok.length)], t: performance.now() });
    if (caps.length > 6) caps.shift();
    wake();
  };

  const start = () => { layout(); fade = 0; fadeTo = quiet() ? 0 : 1; cv.classList.add('on'); if (still || touch) { fade = fadeTo; draw(0); } else wake(); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(start); else start();
})();
