/* Unreel — app logic */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const video = $('#video');

const S = {
  file: null, url: null, name: 'video', title: '', duration: 0,
  frames: [], segments: [], plain: '', tsource: '',
  mode: 'smart', pack: 'shots', busy: false, cancel: false,
  src: 'file', ytId: null, ytUrl: '', yt: null,
};
const hasVideo = () => (S.src === 'yt' ? !!S.ytId : !!S.file);
const MAX_FRAMES = 400;
const BLACK_HELP = 'The recording is coming out black. On a Mac: open Chrome Settings → System, turn off “Use graphics acceleration when available”, relaunch Chrome and try again. Or download the video and upload it.';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- small UI helpers ---------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), msg.length > 120 ? 12000 : 3400);
}
function tStatus(msg, err) {
  const el = $('#transStatus'); el.textContent = msg || ''; el.classList.toggle('err', !!err);
}
function segmented(id, key, onChange) {
  $$(`#${id} button`).forEach(b => b.addEventListener('click', () => {
    if (S.busy) return;
    $$(`#${id} button`).forEach(x => x.classList.toggle('on', x === b));
    S[key] = b.dataset.v; onChange(b.dataset.v);
  }));
}
segmented('mode', 'mode', v => {
  $$('.opt, .stepper').forEach(o => o.classList.toggle('hidden', o.dataset.m !== v));
});
// − / + buttons next to the number
$$('.stepper button').forEach(b => b.addEventListener('click', () => {
  const inp = $('#' + b.dataset.for), dir = +b.dataset.dir;
  let v = parseFloat(inp.value) || 0;
  if (inp.id === 'interval') v = v + dir * (v < 1 || (v === 1 && dir < 0) ? 0.5 : 1);
  else v = v + dir * (v >= 100 ? 10 : v >= 30 ? 5 : 1);
  inp.value = Math.min(+inp.max, Math.max(+inp.min, v));
}));
$$('.stepper input').forEach(i => i.addEventListener('change', () => {
  const v = parseFloat(i.value);
  i.value = isNaN(v) ? i.defaultValue : Math.min(+i.max, Math.max(+i.min, v));
}));
segmented('pack', 'pack', () => { S.packPicked = true; });
// "Clean screenshots" only applies to YouTube screenshots
function syncClean() {
  $('#ytCleanRow').classList.toggle('hidden', S.src !== 'yt' || !$('#wantShots').checked);
  const d = S.src === 'yt' && S.duration ? S.duration / 2 : 0;
  $('#ytCleanHint').innerHTML = 'Hides YouTube’s play button and title. <b>Slower:</b> the video plays at 2× speed'
    + (d ? `, so this one takes about ${d < 60 ? Math.ceil(d) + ' sec' : Math.ceil(d / 60) + ' min'}.` : ', so it takes about half the video’s length.');
}
segmented('smode', 'src', v => {
  const yt = v === 'yt';
  ['#ytSrcRow', '#ytSrcHint'].forEach(s => $(s).classList.toggle('hidden', !yt));
  $('#ytWrap').classList.toggle('hidden', !yt || !S.ytId);
  $('#drop').classList.toggle('hidden', yt);
  $('#videoWrap').classList.toggle('hidden', yt || !S.file);
  if (yt && !S.ytId) setTimeout(() => $('#ytSrcUrl').focus(), 50);
  resetResult(); syncSource(); syncClean();
});

// What the user wants: screenshots and/or transcript
['#wantShots', '#wantTrans'].forEach(s => $(s).addEventListener('change', () => {
  $('#mode').classList.toggle('dim', !$('#wantShots').checked);
  $('#modeLine').classList.toggle('hidden', !$('#wantShots').checked);
  syncSource(); syncClean();
}));

/* ---------- 1. load video ---------- */
const drop = $('#drop');
$('#file').addEventListener('change', e => loadFile(e.target.files[0]));
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) loadFile(f); });

function waitFor(el, ev, ms = 20000) {
  return new Promise((res, rej) => {
    let timer;
    const ok = () => { done(); res(); };
    const bad = () => { done(); rej(new Error('Your browser can’t open this video. Try an .mp4 or .mov.')); };
    function done() { clearTimeout(timer); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); }
    el.addEventListener(ev, ok); el.addEventListener('error', bad);
    timer = setTimeout(() => { done(); rej(new Error('Timed out loading the video.')); }, ms);
  });
}

function showMeta(text) { const m = $('#videoMeta'); m.textContent = text; m.classList.toggle('hidden', !text); }

async function loadFile(f) {
  if (!f || S.busy) return;
  if (!f.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f.name)) return toast('That doesn’t look like a video.');
  if (S.url) URL.revokeObjectURL(S.url);
  resetResult(true);
  S.file = f; S.url = URL.createObjectURL(f); S.name = U.slug(f.name);
  S.title = f.name.replace(/\.[^.]+$/, '') || 'video';
  video.src = S.url;
  try { await waitFor(video, 'loadedmetadata'); } catch (e) { return toast(e.message); }
  S.duration = isFinite(video.duration) ? video.duration : 0;
  if (!S.duration) toast('Couldn’t read the video length. Try converting it to .mp4.');

  const ar = video.videoWidth / video.videoHeight || 16 / 9;
  $('#grid').style.setProperty('--ar', ar);
  $('#grid').style.setProperty('--tw', ar < 1 ? '92px' : '140px');

  $('#videoWrap').classList.remove('hidden');
  drop.classList.add('small'); drop.querySelector('strong').textContent = 'Change video';
  showMeta(`${f.name} · ${U.fmt(S.duration)} · ${video.videoWidth}×${video.videoHeight} · ${(f.size / 1048576).toFixed(1)} MB`);
  $('#folderName').value = U.folderName(S.title);
  syncSource();
  $('#goBtn').focus({ preventScroll: true });
}

// Enable the button + set the From/To range for whichever source is active
function syncSource() {
  if (S.src === 'yt') {
    S.duration = S.yt && S.yt.getDuration ? S.yt.getDuration() : 0;
  } else if (S.file) {
    S.duration = isFinite(video.duration) ? video.duration : 0;
  }
  if (hasVideo()) { $('#rangeStart').value = '00:00'; $('#rangeEnd').value = U.fmt(S.duration); }
  else showMeta('');
  $('#goBtn').disabled = !hasVideo() || S.busy || !($('#wantShots').checked || $('#wantTrans').checked);
}

/* ---------- 1b. YouTube as the video source ---------- */
function ytIdFrom(u) {
  u = (u || '').trim();
  if (/^[\w-]{11}$/.test(u)) return u;
  try {
    const x = new URL(u);
    if (x.hostname.includes('youtu.be')) return x.pathname.slice(1, 12);
    if (x.searchParams.get('v')) return x.searchParams.get('v');
    const m = x.pathname.match(/\/(shorts|embed|live|v)\/([\w-]{11})/);
    if (m) return m[2];
  } catch (_) {}
  return null;
}
let ytApi;
function loadYtApi() {
  if (window.YT && YT.Player) return Promise.resolve();
  if (ytApi) return ytApi;
  ytApi = new Promise(res => {
    window.onYouTubeIframeAPIReady = res;
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
  });
  return ytApi;
}
async function loadYouTube() {
  const url = $('#ytSrcUrl').value.trim(), id = ytIdFrom(url);
  if (!id) return toast('That doesn’t look like a YouTube link.');
  if (S.busy || id === S.ytId) return;
  resetResult(true);
  const btn = $('#ytSrcBtn'); btn.disabled = true; btn.textContent = 'Loading…';
  try {
    await loadYtApi();
    if (S.yt) { S.yt.destroy(); S.yt = null; $('#ytWrap').innerHTML = '<div id="ytPlayer"></div>'; }
    $('#ytWrap').classList.remove('hidden');
    S.ytId = id; S.ytUrl = 'https://www.youtube.com/watch?v=' + id;
    await new Promise(res => {
      S.yt = new YT.Player('ytPlayer', {
        videoId: id, host: 'https://www.youtube-nocookie.com',
        playerVars: { controls: 0, disablekb: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, playsinline: 1 },
        events: { onReady: e => { e.target.mute(); res(); } },
      });
    });
    // duration is sometimes 0 until the video is cued
    for (let i = 0; i < 20 && !S.yt.getDuration(); i++) await sleep(150);
    const d = S.yt.getVideoData ? S.yt.getVideoData() : {};
    S.title = d.title || 'YouTube video ' + id;
    $('#folderName').value = U.folderName(S.title);
    showMeta(`${S.title} · ${U.fmt(S.yt.getDuration())} · YouTube`);
    syncSource(); syncClean();
    $('#goBtn').focus({ preventScroll: true });
  } catch (e) {
    toast('Couldn’t load that video: ' + e.message);
  }
  btn.disabled = false; btn.textContent = 'Load';
}
$('#ytSrcBtn').addEventListener('click', loadYouTube);
$('#ytSrcUrl').addEventListener('keydown', e => { if (e.key === 'Enter') loadYouTube(); });
$('#ytSrcUrl').addEventListener('paste', () => setTimeout(() => { if (ytIdFrom($('#ytSrcUrl').value)) loadYouTube(); }, 30));

// Tab capture: the browser records this tab, we crop to the player
const cap = { stream: null, vid: null, crop: false };
async function startCapture() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia)
    throw new Error('This browser can’t record the YouTube player. Use Chrome or Edge on a computer, or download the video and upload it.');
  const frame = $('#ytWrap iframe');
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', frameRate: 30 }, audio: false,
    preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude',
  });
  const track = stream.getVideoTracks()[0];
  const surface = track.getSettings().displaySurface;
  if (surface && surface !== 'browser') { track.stop(); throw new Error('Please choose “This tab” (not a window or the whole screen).'); }
  cap.crop = false;
  if (window.CropTarget && track.cropTo) {
    try { await track.cropTo(await CropTarget.fromElement(frame)); cap.crop = true; } catch (_) {}
  }
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
  await v.play();
  cap.stream = stream; cap.vid = v;
  await ytPrime();
}
// True when the captured player is (almost) completely black
function isBlack() {
  const [x, y, rw, rh] = ytRect();
  sctx.drawImage(cap.vid, x, y, rw, rh, 0, 0, 64, 36);
  const d = sctx.getImageData(0, 0, 64, 36).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
  return sum / (d.length / 4 * 3) < 4;
}
function stopCapture() {
  if (cap.stream) cap.stream.getTracks().forEach(t => t.stop());
  cap.stream = cap.vid = null;
}
// Chrome only sends a new recorded frame when something on screen changes. A paused video
// changes nothing, so the recording froze until the mouse moved. A tiny dot in the player's
// corner flickers while we wait, which makes Chrome send the next frame right away.
function ping() {
  let p = $('#ytPing');
  if (!p) {
    p = document.createElement('i'); p.id = 'ytPing';
    p.style.cssText = 'position:absolute;right:0;bottom:0;width:2px;height:2px;z-index:2;pointer-events:none;background:#000';
    $('#ytWrap').appendChild(p);
  }
  p.dataset.on = p.dataset.on === '1' ? '0' : '1';
  p.style.background = p.dataset.on === '1' ? '#151515' : '#000';
}
const nextFrame = v => new Promise(r => {
  let done = false, iv = 0, to = 0;
  const fin = () => { if (done) return; done = true; clearInterval(iv); clearTimeout(to); r(); };
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(fin);
  ping(); iv = setInterval(ping, 100);
  to = setTimeout(fin, 1500);
});
// Chrome on Mac (and Safari) won't draw a YouTube frame until the player has played once.
// It's muted, so the browser always allows it to play. Play a moment, then pause.
async function ytPrime() {
  const p = S.yt;
  p.mute();
  const st = p.getPlayerState();
  if (st === 1 || st === 2) return;                       // already playing / paused after playing
  p.playVideo();
  for (let i = 0; i < 80; i++) {                          // ≤ ~8s
    await sleep(100);
    if (p.getPlayerState() === 1 && p.getCurrentTime() > 0) break;
  }
  p.pauseVideo();
  await sleep(200);
}
async function ytSeek(t) {
  const p = S.yt;
  await ytPrime();
  p.seekTo(t, true); p.pauseVideo();
  for (let i = 0; i < 60; i++) {           // wait until YouTube is really there (≤ ~6s)
    await sleep(100);
    const st = p.getPlayerState();
    if (Math.abs(p.getCurrentTime() - t) < 0.6 && st !== 3) break;
  }
  await sleep(250);
  await nextFrame(cap.vid); await nextFrame(cap.vid);
}
// Clean mode: a paused YouTube player shows its play button and title, a playing one doesn't.
// So instead of pausing at each moment, play the muted video at 2× and grab frames as it passes them.
function shield(on) {
  let d = $('#ytShield');
  if (on && !d) { d = document.createElement('div'); d.id = 'ytShield'; d.className = 'ytshield'; $('#ytWrap').appendChild(d); }
  if (!on && d) d.remove();                // blocks the mouse: hovering would bring the title back
}
async function ytPlayFrom(t) {
  const p = S.yt;
  p.seekTo(Math.max(0, t), true); p.playVideo();
  for (let i = 0; i < 80; i++) {           // ≤ ~8s
    await sleep(100);
    if (p.getPlayerState() === 1 && Math.abs(p.getCurrentTime() - t) < 3) break;
  }
}
async function runPlaying(times, start, end, maxW, onProgress) {
  const p = S.yt;
  shield(true);
  try {
    await ytPrime();
    p.setPlaybackRate(2);
    // Warm up so the title fades out, then go back to the start
    await ytPlayFrom(start); await sleep(3500);
    await ytPlayFrom((times ? times[0] : start) - 0.6);
    const now = () => p.getCurrentTime();
    const keepPlaying = () => { const st = p.getPlayerState(); if (st === 2 || st === 5 || st === -1) p.playVideo(); };
    if (times) {
      for (let i = 0; i < times.length && !S.cancel; i++) {
        const t = times[i];
        if (t - now() > 12) await ytPlayFrom(t - 1);      // long gap: jump ahead instead of waiting
        while (now() < t && !S.cancel && p.getPlayerState() !== 0) { keepPlaying(); await sleep(25); }
        if (S.cancel) break;
        await nextFrame(cap.vid);
        await addFrame(Math.min(now(), end), maxW);
        onProgress((i + 1) / times.length, `${i + 1} of ${times.length}`);
        if (p.getPlayerState() === 0) break;
      }
    } else {
      const sens = +$('#sens').value, thr = 30 * (1 - sens / 100) + 2;
      const minGap = 0.8, maxGap = 20;
      let last = null, lastT = -1e9, prevT = -1;
      while (!S.cancel) {
        keepPlaying();
        await nextFrame(cap.vid);
        const t = now();
        if (t >= end || p.getPlayerState() === 0) break;
        if (t - prevT < 0.4) { await sleep(40); continue; }   // check about every 0.4s of video
        prevT = t;
        const sig = signature();
        if (!last || t - lastT >= maxGap || (t - lastT >= minGap && diff(sig, last) > thr)) {
          await addFrame(t, maxW); last = sig; lastT = t;
          if (S.frames.length >= MAX_FRAMES) { toast(`Stopped at ${MAX_FRAMES} screenshots. Lower the sensitivity.`); break; }
        }
        onProgress((t - start) / (end - start), `${S.frames.length} so far · ${U.fmt(t)} of ${U.fmt(end)}`);
      }
    }
  } finally {
    try { p.pauseVideo(); p.setPlaybackRate(1); } catch (_) {}
    shield(false);
  }
}

// Where the player sits inside the captured frame (only needed without CropTarget)
function ytRect() {
  const v = cap.vid;
  if (cap.crop) return [0, 0, v.videoWidth, v.videoHeight];
  const r = $('#ytWrap iframe').getBoundingClientRect(), k = v.videoWidth / window.innerWidth;
  return [r.left * k, r.top * k, r.width * k, r.height * k];
}

function getRange() {
  let a = U.parseTime($('#rangeStart').value), b = U.parseTime($('#rangeEnd').value);
  if (isNaN(a)) a = 0;
  if (isNaN(b) || $('#rangeEnd').value.trim() === U.fmt(S.duration)) b = S.duration;
  a = Math.max(0, Math.min(a, S.duration)); b = Math.max(0, Math.min(b, S.duration));
  return [a, b];
}

/* ---------- 2. screenshots ---------- */
const full = document.createElement('canvas');
const small = document.createElement('canvas'); small.width = 64; small.height = 36;
const sctx = small.getContext('2d', { willReadFrequently: true });

function seek(t) {
  if (S.src === 'yt') return ytSeek(t);
  return new Promise(res => {
    let timer;
    const done = () => { clearTimeout(timer); video.removeEventListener('seeked', done); res(); };
    video.addEventListener('seeked', done);
    timer = setTimeout(done, 4000);
    video.currentTime = Math.min(Math.max(0, t), Math.max(0, S.duration - 0.05));
  });
}
function drawSrc(ctx, w, h) {
  if (S.src === 'yt') { const [x, y, rw, rh] = ytRect(); ctx.drawImage(cap.vid, x, y, rw, rh, 0, 0, w, h); }
  else ctx.drawImage(video, 0, 0, w, h);
}
function srcSize() {
  if (S.src === 'yt') { const r = ytRect(); return [Math.round(r[2]), Math.round(r[3])]; }
  return [video.videoWidth, video.videoHeight];
}
function grab(maxW) {
  const [w, h] = srcSize();
  const sc = maxW && w > maxW ? maxW / w : 1;
  full.width = Math.round(w * sc); full.height = Math.round(h * sc);
  drawSrc(full.getContext('2d'), full.width, full.height);
  return new Promise(r => full.toBlob(r, 'image/jpeg', 0.85));
}
function signature() {
  drawSrc(sctx, 64, 36);
  const d = sctx.getImageData(0, 0, 64, 36).data, g = new Uint8Array(64 * 36);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) | 0;
  return g;
}
function diff(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; }

async function addFrame(t, maxW) {
  // If the first 3 screenshots are all pure black, the capture itself is broken (not just a dark intro)
  if (S.src === 'yt' && S.blackRun >= 0) {
    if (isBlack()) { if (++S.blackRun >= 3) throw new Error(BLACK_HELP); }
    else S.blackRun = -1;
  }
  const blob = await grab(maxW);
  const f = { t, blob, url: URL.createObjectURL(blob), on: true };
  S.frames.push(f); addThumb(f, S.frames.length - 1);
}

// Takes the screenshots. onProgress(0..1, text)
async function runShots(onProgress) {
  const [start, end] = getRange();
  if (end - start < 0.2) throw new Error('Pick a longer section (From / To in More options).');
  const maxW = +$('#maxW').value;

  let times = null;
  if (S.mode === 'interval') {
    const step = Math.max(0.5, +$('#interval').value || 3);
    times = []; for (let t = start + 0.05; t < end; t += step) times.push(t);
  } else if (S.mode === 'count') {
    const n = Math.max(1, Math.min(1000, Math.round(+$('#count').value || 20)));
    times = []; for (let i = 0; i < n; i++) times.push(start + (end - start) * (i + 0.5) / n);
  }
  if (times && times.length > MAX_FRAMES) times = times.slice(0, MAX_FRAMES);

  if (S.src === 'file') { try { await video.play(); video.pause(); } catch (_) { /* iOS warm-up, harmless if it fails */ } }
  try {
    if (S.src === 'yt' && $('#ytClean').checked) {
      await runPlaying(times, start, end, maxW, onProgress);
    } else if (times) {
      for (let i = 0; i < times.length && !S.cancel; i++) {
        await seek(times[i]); await addFrame(times[i], maxW);
        onProgress((i + 1) / times.length, `${i + 1} of ${times.length}`);
      }
    } else {
      // Smart: sample the video, keep a frame when it differs enough from the last kept one
      const sens = +$('#sens').value;                 // 1..100
      const thr = 30 * (1 - sens / 100) + 2;          // mean pixel diff (0..255)
      const step = S.src === 'yt' ? Math.max(1.5, (end - start) / 200) : Math.max(0.25, (end - start) / 800);
      const minGap = 0.8, maxGap = 20;
      let last = null, lastT = -1e9;
      for (let t = start + 0.05; t < end && !S.cancel; t += step) {
        await seek(t);
        const sig = signature();
        if (!last || t - lastT >= maxGap || (t - lastT >= minGap && diff(sig, last) > thr)) {
          await addFrame(t, maxW); last = sig; lastT = t;
          if (S.frames.length >= MAX_FRAMES) { toast(`Stopped at ${MAX_FRAMES} screenshots. Lower the sensitivity.`); break; }
        }
        onProgress((t - start) / (end - start), `${S.frames.length} so far · ${U.fmt(t)} of ${U.fmt(end)}`);
      }
    }
  } finally {
    stopCapture();
  }
  onProgress(1, `✓ ${S.frames.length} screenshots`);
}

function addThumb(f, i) {
  const b = document.createElement('button');
  b.className = 'thumb' + (f.on ? '' : ' off');
  b.style.setProperty('--i', i % 12);
  const img = document.createElement('img'); img.src = f.url; img.alt = ''; img.loading = 'lazy';
  const sp = document.createElement('span'); sp.textContent = `${U.num(i + 1)} · ${U.fmt(f.t)}`;
  b.append(img, sp);
  b.addEventListener('click', () => { f.on = !f.on; b.classList.toggle('off', !f.on); refresh(); });
  $('#grid').appendChild(b);
  $('#gridHead').classList.remove('hidden');
  refresh();
}
function setAll(on) { S.frames.forEach(f => f.on = on); $$('.thumb').forEach(t => t.classList.toggle('off', !on)); refresh(); }
$('#allOn').addEventListener('click', () => setAll(true));
$('#allOff').addEventListener('click', () => setAll(false));

/* ---------- 3. transcript ---------- */
function setTranscript(segments, plain, source) {
  S.segments = segments || []; S.plain = plain || ''; S.tsource = source;
  const v = $('#tview'); v.innerHTML = '';
  if (S.segments.length) {
    S.segments.forEach(s => {
      const d = document.createElement('div'), b = document.createElement('b'), p = document.createElement('p');
      b.textContent = U.fmt(s.start); p.textContent = s.text; d.append(b, p); v.appendChild(d);
    });
  } else if (S.plain) {
    const p = document.createElement('p'); p.textContent = S.plain; v.appendChild(p);
  }
  $('#tdetails').classList.toggle('hidden', !S.segments.length && !S.plain);
  refresh();
  return (S.segments.length ? S.segments.map(s => s.text).join(' ') : S.plain).split(/\s+/).filter(Boolean).length;
}

// Gets the transcript the best way for this video. onProgress(0..1, text). Returns a status line.
async function runTranscript(onProgress) {
  // 1) the user pasted their own
  if ($('#pasteBox').value.trim()) {
    const { segments, plain } = U.parseTranscript($('#pasteBox').value, S.duration);
    const w = setTranscript(segments, plain, 'Pasted by user');
    onProgress(1, `✓ ${w.toLocaleString()} words (yours)`);
    return;
  }
  // 2) YouTube captions
  if (S.src === 'yt') {
    onProgress(0.3, 'Getting captions from YouTube…');
    const lang = $('#lang').value;
    const r = await fetch('/api/youtube?url=' + encodeURIComponent(S.ytUrl) + (lang ? '&lang=' + lang : ''));
    const j = await r.json().catch(() => ({ error: 'Server not reachable.' }));
    if (!r.ok || j.error) throw new Error((j.error || 'Couldn’t get captions.') + ' Tip: on YouTube, open “Show transcript”, copy it, and paste it in More options.');
    const w = setTranscript(j.segments, '', 'YouTube captions' + (j.auto ? ' (auto-generated)' : ''));
    onProgress(1, `✓ ${w.toLocaleString()} words`);
    return;
  }
  // 3) Auto: decode audio in the browser → 16 kHz mono → 2-minute WAV chunks → /api/transcribe
  const lang = $('#lang').value, key = $('#groqKey').value.trim();
  onProgress(0.02, 'Reading audio…');
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const decode = buf => new Promise((res, rej) => { const p = ac.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
  let decoded;
  try {
    try { decoded = await decode(await S.file.arrayBuffer()); }
    catch (_) {
      // iPhone .mov: Safari can't read it whole, so pull out just the audio track and decode that
      const aac = U.extractAac(new Uint8Array(await S.file.arrayBuffer()));
      if (!aac) throw 0;
      decoded = await decode(aac.slice().buffer);
    }
  } catch (_) {
    throw new Error('Couldn’t read audio from this video (it may have no sound). You can paste a transcript in More options.');
  } finally { if (ac.close) ac.close(); }

  onProgress(0.06, 'Preparing audio…');
  const SR = 16000;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OAC(1, Math.max(1, Math.ceil(decoded.duration * SR)), SR);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const data = (await off.startRendering()).getChannelData(0);

  const [a, b] = S.duration ? getRange() : [0, decoded.duration];
  const s0 = Math.floor(a * SR), s1 = Math.min(data.length, Math.floor(b * SR));
  const CH = 120 * SR;                               // 2 min ≈ 3.8 MB (fits Vercel's 4.5 MB limit)
  const total = Math.ceil((s1 - s0) / CH);
  const segs = [];
  for (let i = s0, n = 0; i < s1 && !S.cancel; i += CH, n++) {
    onProgress(0.1 + 0.9 * n / total, `Writing down every word… part ${n + 1} of ${total}`);
    const slice = data.subarray(i, Math.min(i + CH, s1));
    if (U.rms(slice) < 0.002) continue;               // skip silence
    const r = await fetch('/api/transcribe' + (lang ? '?lang=' + lang : ''), {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'audio/wav' }, key ? { 'x-groq-key': key } : {}),
      body: U.encodeWav(slice, SR),
    });
    const j = await r.json().catch(() => ({ error: 'Transcription server not reachable.' }));
    if (!r.ok || j.error) throw new Error(j.error || 'Transcription failed.');
    const offset = i / SR;
    (j.segments || []).forEach(s => { const t = (s.text || '').trim(); if (t) segs.push({ start: s.start + offset, end: s.end + offset, text: t }); });
  }
  const w = setTranscript(segs, '', 'Auto (Whisper)');
  onProgress(1, w ? `✓ ${w.toLocaleString()} words` : 'No speech found');
}

// Upload a transcript file → put it in the paste box
$('#tFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  $('#pasteBox').value = await f.text(); e.target.value = '';
  toast('Transcript added. Unreel will use it.');
});

/* ---------- the one button ---------- */
function stepUI(id, state, text) {
  const el = $('#' + id);
  el.className = 'pstep ' + state;          // '', 'run', 'ok', 'err', 'skip'
  el.querySelector('span').textContent = text || '';
}
function resetResult(clearAll) {
  if (S.busy) return;
  S.frames.forEach(f => URL.revokeObjectURL(f.url));
  S.frames = []; $('#grid').innerHTML = ''; $('#gridHead').classList.add('hidden');
  if (clearAll) { S.segments = []; S.plain = ''; S.tsource = ''; $('#tview').innerHTML = ''; }
  $('#tdetails').classList.add('hidden'); tStatus('');
  $('#progress').classList.add('hidden'); $('#result').classList.add('hidden');
  refresh();
}

async function run() {
  if (!hasVideo() || S.busy) return;
  const wantShots = $('#wantShots').checked, wantTrans = $('#wantTrans').checked;
  if (!wantShots && !wantTrans) return toast('Pick screenshots, transcript, or both.');
  resetResult(true);
  S.busy = true; S.cancel = false; S.blackRun = 0;
  $('#goBtn').disabled = true; $('#cancelBtn').classList.remove('hidden');
  $('#progress').classList.remove('hidden'); $('#result').classList.remove('hidden');
  $('#zipBtn').disabled = true; $('#doneTitle').textContent = 'Working on it…'; $('.done').classList.remove('ready');
  $('#tool').classList.add('working');

  // overall progress = average of the parts the user asked for
  const prog = { shots: wantShots ? 0 : null, trans: wantTrans ? 0 : null };
  const paint = () => {
    const parts = Object.values(prog).filter(v => v != null);
    const p = parts.reduce((a, b) => a + b, 0) / parts.length;
    // Shown progress runs ahead at the start and slows near the end: feels quicker
    $('#pfill').style.width = ((1 - Math.pow(1 - p, 1.3)) * 100).toFixed(1) + '%';
  };
  if (S.src === 'file') setTimeout(() => $('#progress').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  stepUI('stepShots', wantShots ? 'run' : 'skip', wantShots ? 'Starting…' : 'Skipped');
  stepUI('stepTrans', wantTrans ? 'run' : 'skip', wantTrans ? 'Waiting…' : 'Skipped');
  paint();

  // YouTube: the tab recording must start right away (the browser only allows it straight after a click)
  if (wantShots && S.src === 'yt') {
    try { await startCapture(); }
    catch (e) {
      stepUI('stepShots', 'err', e.name === 'NotAllowedError' ? 'Tab sharing was cancelled' : e.message);
      prog.shots = 1; paint();
    }
  }

  const shots = wantShots && !(S.src === 'yt' && !cap.stream)
    ? runShots((p, t) => { prog.shots = p; stepUI('stepShots', 'run', t); paint(); })
        .then(() => stepUI('stepShots', S.frames.length ? 'ok' : 'err', S.frames.length ? `✓ ${S.frames.length} screenshots` : 'No screenshots'))
        .catch(e => {
          const black = e.message === BLACK_HELP;
          stepUI('stepShots', 'err', black ? 'The recording came out black' : e.message);
          if (black) toast(BLACK_HELP);
        })
        .finally(() => { prog.shots = 1; paint(); })
    : Promise.resolve();
  const trans = wantTrans
    ? runTranscript((p, t) => { prog.trans = p; stepUI('stepTrans', 'run', t); paint(); })
        .then(() => stepUI('stepTrans', 'ok', $('#stepTrans span').textContent))
        .catch(e => { stepUI('stepTrans', 'err', 'Couldn’t get it'); tStatus(e.message, true); })
        .finally(() => { prog.trans = 1; paint(); })
    : Promise.resolve();

  await Promise.all([shots, trans]);
  S.busy = false;
  $('#cancelBtn').classList.add('hidden');
  $('#tool').classList.remove('working');
  syncSource(); refresh();
  const ok = S.frames.length || S.segments.length || S.plain;
  $('#doneTitle').textContent = S.cancel ? 'Stopped. Here’s what you have so far' : ok ? 'Your folder is ready' : 'Nothing came out';
  $('.done').classList.toggle('ready', !!ok);
  if (ok) setTimeout(() => $('.done').scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  if (ok) $('#zipBtn').focus({ preventScroll: true });
}
$('#goBtn').addEventListener('click', run);
$('#cancelBtn').addEventListener('click', () => { S.cancel = true; });

/* ---------- 4. export ---------- */
function refresh() {
  const on = S.frames.filter(f => f.on).length;
  $('#frameCount').textContent = `${on} of ${S.frames.length} screenshots in the folder`;
  const hasT = S.segments.length || S.plain;
  const parts = [];
  if (S.frames.length) parts.push(`${on} screenshots`);
  if (hasT) parts.push(S.segments.length ? `transcript · ${S.segments.length} lines` : 'transcript (no timestamps)');
  $('#summary').textContent = parts.join('  ·  ');
  $('#zipBtn').disabled = S.busy || !(on || hasT);
  $('#packRow').classList.toggle('hidden', on < 2);
  // Lots of screenshots: recommend sheets (AIs limit how many images you can attach at once)
  const many = on >= 9;
  $('#pack [data-v=sheets]').classList.toggle('rec', many);
  $('#packHint').textContent = on > 20
    ? 'Sheets recommended: most AIs take about 20 images per message. Each sheet holds 9 screenshots.'
    : many ? 'Sheets recommended: 9 screenshots per image, so fewer files to upload.'
    : 'Single images keep every detail, best when there’s text or code on screen.';
  if (!S.packPicked) {
    S.pack = many ? 'sheets' : 'shots';
    $$('#pack button').forEach(b => b.classList.toggle('on', b.dataset.v === S.pack));
  }
}

async function makeSheets(frames) {
  const bmps0 = await createImageBitmap(frames[0].blob);
  const portrait = bmps0.height > bmps0.width; bmps0.close && bmps0.close();
  const cols = portrait ? 5 : 3, rowsPer = portrait ? 2 : 3, per = cols * rowsPer;
  const cw = portrait ? 360 : 640, label = 44, gap = 8;
  const blobs = [];
  for (let i = 0; i < frames.length; i += per) {
    const group = frames.slice(i, i + per);
    const bmps = await Promise.all(group.map(f => createImageBitmap(f.blob)));
    const ch = Math.round(cw * bmps[0].height / bmps[0].width);
    const rows = Math.ceil(group.length / cols);
    const c = document.createElement('canvas');
    c.width = gap + cols * (cw + gap); c.height = gap + rows * (ch + label + gap);
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.font = '600 24px Inter, system-ui, sans-serif'; x.textBaseline = 'middle';
    group.forEach((f, j) => {
      const px = gap + (j % cols) * (cw + gap), py = gap + Math.floor(j / cols) * (ch + label + gap);
      x.drawImage(bmps[j], px, py, cw, ch);
      x.fillStyle = '#fff'; x.fillText(`#${U.num(i + j + 1)}   ${U.fmt(f.t)}`, px + 4, py + ch + label / 2);
    });
    bmps.forEach(b => b.close && b.close());
    blobs.push(await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)));
  }
  return { blobs, per };
}

async function exportZip() {
  const btn = $('#zipBtn'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Packing…';
  try {
    const folder = U.folderName($('#folderName').value || S.title);
    const frames = S.frames.filter(f => f.on).map((f, i) => ({ t: f.t, blob: f.blob, name: `${U.num(i + 1)}_${U.fmtFile(f.t)}.jpg` }));
    // Screenshots as single images, sheets (grids), or both
    const pack = frames.length > 1 ? S.pack : 'shots';
    const wantSheets = pack !== 'shots', wantFrames = pack !== 'sheets';
    const files = wantFrames ? frames.map(f => ({ path: `${folder}/frames/${f.name}`, data: f.blob })) : [];
    const sheetName = i => `sheets/sheet_${String(i + 1).padStart(2, '0')}.jpg`;
    let per = 9;
    if (wantSheets) {
      const sh = await makeSheets(frames); per = sh.per;
      sh.blobs.forEach((b, i) => files.push({ path: `${folder}/${sheetName(i)}`, data: b }));
    }
    const refs = frames.map((f, i) => wantFrames ? `frames/${f.name}` : sheetName(Math.floor(i / per)));

    const hasTranscript = !!(S.segments.length || S.plain);
    const [start, end] = S.duration ? getRange() : [0, 0];
    const groups = U.assign(frames, S.segments);
    const notes = $('#notes').value.trim();

    files.unshift({ path: `${folder}/README_for_AI.md`, data: U.buildReadme({
      title: S.title || folder, fileName: S.src === 'yt' ? S.ytUrl : (S.file && S.file.name), duration: S.duration, start, end,
      frames, groups, segments: S.segments, plain: S.plain, notes,
      transcriptSource: S.tsource, sheets: wantSheets, pack, refs, perSheet: per, hasTranscript,
    }) });
    if (hasTranscript) files.push({ path: `${folder}/transcript.txt`, data: U.transcriptText(S.segments, S.plain) });
    files.push({ path: `${folder}/timeline.json`, data: JSON.stringify({
      title: S.title || folder, duration: S.duration, notes,
      screenshots: frames.map((f, i) => ({ n: i + 1, time: +f.t.toFixed(2), file: refs[i], said: (groups[i] || []).map(s => s.text).join(' ') })),
      transcript: S.segments.length ? S.segments.map(s => ({ start: +s.start.toFixed(2), end: +(s.end || s.start).toFixed(2), text: s.text })) : S.plain,
    }, null, 2) });

    const zip = await U.makeZip(files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip); a.download = folder + '.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('Folder downloaded. Unzip it and drop the files into your AI.');
  } catch (e) {
    toast('Export failed: ' + e.message);
  }
  btn.textContent = label; refresh();
}
$('#zipBtn').addEventListener('click', exportZip);

$('#copyBtn').addEventListener('click', async () => {
  const notes = $('#notes').value.trim();
  const p = 'I’m sharing screenshots and the transcript of a video. Read README_for_AI.md first. It has the full timeline and matches each screenshot to what is being said at that moment.' + (notes ? '\n\n' + notes : '');
  try { await navigator.clipboard.writeText(p); toast('Prompt copied.'); }
  catch (_) { toast('Couldn’t copy on this browser.'); }
});

refresh();
