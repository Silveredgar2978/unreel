/* Unreel — app logic */

/* ---------- anonymous usage stats (PostHog) ----------
   Counts what people do (loaded a video, pressed Unreel it, downloaded) so we know what's used.
   Never sends the video, the link, the transcript or anything personal. No cookies: each visit is anonymous. */
const PH_KEY = 'phc_v97Tcg255y5yMDzfUB8UfbamkNkGnsKSvHpbyP9GSg25';                                    // PostHog project key (phc_…). Empty = stats off.
const PH_HOST = 'https://us.i.posthog.com';
const phQueue = [];
function track(event, props) {
  if (!PH_KEY) return;
  if (window.posthog && window.posthog.capture) window.posthog.capture(event, props || {});
  else phQueue.push([event, props]);
}
if (PH_KEY) {
  const s = document.createElement('script');
  s.async = true; s.src = PH_HOST.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
  s.onload = () => {
    window.posthog.init(PH_KEY, {
      api_host: PH_HOST, persistence: 'memory', person_profiles: 'never',
      autocapture: false, capture_pageview: true, capture_pageleave: true, disable_session_recording: true, ip: false,
    });
    phQueue.splice(0).forEach(([e, p]) => window.posthog.capture(e, p || {}));
  };
  document.head.appendChild(s);
}
const srcName = () => S.src === 'file' ? 'upload' : S.plat;      // upload / youtube / tiktok / instagram
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const video = $('#video');

const S = {
  file: null, url: null, name: 'video', title: '', duration: 0,
  frames: [], segments: [], plain: '', tsource: '',
  mode: 'smart', pack: 'shots', busy: false, cancel: false,
  src: 'file', ytId: null, ytUrl: '', yt: null,
  plat: 'youtube', live: false, box: null, finish: false,   // live = TikTok / Instagram (recorded while it plays)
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
    $$(`#${id} button`).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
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
  $('#ytCleanRow').classList.toggle('hidden', S.src !== 'yt' || S.live || !$('#wantShots').checked);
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
// keyboard: Enter or Space on the drop box opens the file picker
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });
// toggle buttons tell screen readers which one is selected
$$('.seg button').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on')));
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
  track('video_loaded', { source: 'upload', seconds: Math.round(S.duration), mb: Math.round(f.size / 1048576) });
}

// Enable the button + set the From/To range for whichever source is active
function syncSource() {
  if (S.src === 'yt') {
    S.duration = S.live ? (TT.dur || 0) : S.yt && S.yt.getDuration ? S.yt.getDuration() : 0;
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
/* ---------- 1c. TikTok / Instagram: their own players, recorded while they play ---------- */
function linkFrom(u) {
  u = (u || '').trim();
  const yt = ytIdFrom(u);
  if (yt) return { plat: 'youtube', id: yt };
  let x; try { x = new URL(/^https?:/i.test(u) ? u : 'https://' + u); } catch (_) { return null; }
  const h = x.hostname.replace(/^www\./, '');
  if (/(^|\.)tiktok\.com$/.test(h)) {
    const m = x.pathname.match(/\/(?:video|photo|v1|v2)\/(\d{8,})/);
    const user = (x.pathname.match(/^\/@([\w.-]+)/) || [])[1];
    return { plat: 'tiktok', id: m ? m[1] : null, url: x.href, user };     // no id = short link, resolved by the server
  }
  if (/(^|\.)instagram\.com$/.test(h) || h === 'instagr.am') {
    const m = x.pathname.match(/\/(reels?|p|tv)\/([\w-]{5,})/);
    if (!m) return null;
    const user = (x.pathname.match(/^\/([\w.]+)\/(?:reels?|p|tv)\//) || [])[1];
    return { plat: 'instagram', id: m[2], kind: m[1] === 'p' ? 'p' : m[1] === 'tv' ? 'tv' : 'reel', user };
  }
  return null;
}
const TT = { state: -1, time: 0, dur: 0, at: 0 };
const ttNow = () => TT.time + (TT.state === 1 && TT.at ? (performance.now() - TT.at) / 1000 : 0);
window.addEventListener('message', e => {
  const d = e.data;
  if (d && d['x-tiktok-player']) {
    if (d.type === 'onStateChange') { TT.state = d.value; if (d.value === 1 && !TT.at) TT.at = performance.now(); }
    if (d.type === 'onCurrentTime' && d.value) {
      TT.time = d.value.currentTime; TT.at = performance.now();
      if (d.value.duration && !TT.dur) { TT.dur = d.value.duration; if (S.plat === 'tiktok' && !S.busy) { syncSource(); showMeta(`${S.title} · ${U.fmt(TT.dur)} · TikTok`); } }
    }
  } else if (typeof d === 'string' && /instagram\.com$/.test(e.origin) && d.includes('MEASURE')) {
    try { const h = JSON.parse(d).details.height; if (h > 200 && S.plat === 'instagram') $('#ytWrap').style.height = h + 'px'; } catch (_) {}
  }
});
async function loadLive(L) {
  if (S.yt) { S.yt.destroy(); S.yt = null; }
  Object.assign(TT, { state: -1, time: 0, dur: 0, at: 0 });
  let id = L.id, title = '';
  if (L.plat === 'tiktok') {
    try {                                       // short links + the video's caption for the folder name
      const r = await fetch('/api/link?url=' + encodeURIComponent(L.url || ''));
      const j = await r.json();
      if (j.id) id = j.id;
      title = (j.title || '').replace(/#[^\s#]+/g, '').replace(/\s+/g, ' ').trim() || (j.author ? 'TikTok by @' + j.author : '');
    } catch (_) {}
    if (!id) throw new Error('Couldn’t open that TikTok link. Try the full link (tiktok.com/@user/video/…).');
    title = title || (L.user ? 'TikTok by @' + L.user : 'TikTok ' + id);
    S.ytUrl = L.url && /\/video\//.test(L.url) ? L.url : 'https://www.tiktok.com/video/' + id;
  } else {
    title = L.user ? `Instagram reel by @${L.user}` : 'Instagram reel ' + id;
    S.ytUrl = `https://www.instagram.com/${L.kind}/${id}/`;
  }
  const src = L.plat === 'tiktok'
    ? `https://www.tiktok.com/player/v1/${id}?controls=1&progress_bar=1&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0&loop=0`
    : `https://www.instagram.com/${L.kind}/${id}/embed/`;
  const w = $('#ytWrap');
  w.className = 'live ' + L.plat; w.style.height = '';
  // the whole video must fit on screen while it records (between the header and the status bar)
  w.style.maxWidth = L.plat === 'tiktok' ? Math.max(220, Math.min(340, Math.floor((innerHeight - 260) * 9 / 16))) + 'px' : '';
  if (!(L.plat === 'tiktok' ? /^\d{8,25}$/ : /^[\w-]{5,40}$/).test(String(id))) throw new Error('That link doesn’t look right.');
  const ifr = document.createElement('iframe');
  ifr.src = src; ifr.allow = 'autoplay; encrypted-media; fullscreen'; ifr.allowFullscreen = true;
  if (L.plat === 'instagram') ifr.setAttribute('scrolling', 'no');
  w.replaceChildren(ifr);
  S.ytId = L.plat + ':' + id; S.plat = L.plat; S.live = true;
  S.title = title;
  $('#folderName').value = U.folderName(S.title);
  showMeta(`${S.title} · ${L.plat === 'tiktok' ? 'TikTok' : 'Instagram'}`);
}

async function loadYouTube() {
  const url = $('#ytSrcUrl').value.trim(), L = linkFrom(url);
  if (!L || S.busy || S.linkLoading) return;
  const key = L.plat + ':' + (L.id || L.url);
  S.loadedText = $('#ytSrcUrl').value;
  resetResult(true);
  S.linkLoading = true; syncLinkUi();
  try {
    S.linkKey = key;
    if (L.plat !== 'youtube') {
      await loadLive(L);
      track('video_loaded', { source: L.plat });
      syncSource(); syncClean(); $('#goBtn').focus({ preventScroll: true });
      return linkDone();
    }
    const id = L.id;
    await loadYtApi();
    if (S.yt) S.yt.destroy();
    S.yt = null; S.live = false; S.plat = 'youtube';
    $('#ytWrap').className = ''; $('#ytWrap').style.height = '';
    $('#ytWrap').innerHTML = '<div id="ytPlayer"></div>';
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
    track('video_loaded', { source: 'youtube', seconds: Math.round(S.yt.getDuration()) });
    $('#goBtn').focus({ preventScroll: true });
  } catch (e) {
    S.linkKey = null; S.loadedText = null;
    toast('Couldn’t load that video: ' + e.message);
  }
  linkDone();
}
// After a load: if the box changed meanwhile, load the new link
function linkDone() {
  S.linkLoading = false; syncLinkUi();
  if ($('#ytSrcUrl').value !== S.loadedText) autoLoad();
}
// No Load button: a valid link loads by itself. The small × clears the box and the video.
function syncLinkUi() {
  const v = $('#ytSrcUrl').value;
  $('#ytSrcRow').classList.toggle('loading', !!S.linkLoading);
  $('#ytSrcClear').classList.toggle('hidden', !v || !!S.linkLoading);
  $('#ytSrcClear').disabled = S.busy;
}
let autoT;
function autoLoad(delay = 350) {
  clearTimeout(autoT);
  autoT = setTimeout(() => {
    const v = $('#ytSrcUrl').value;
    if (v !== S.loadedText && linkFrom(v)) loadYouTube();
  }, delay);
}
function clearLink() {
  if (S.busy) return;
  clearTimeout(autoT);
  $('#ytSrcUrl').value = ''; S.loadedText = null; S.linkKey = null;
  if (S.yt) { try { S.yt.destroy(); } catch (_) {} S.yt = null; }
  const w = $('#ytWrap'); w.className = 'hidden'; w.style.height = ''; w.style.maxWidth = ''; w.innerHTML = '<div id="ytPlayer"></div>';
  S.ytId = null; S.live = false; S.plat = null; S.title = ''; S.ytUrl = '';
  resetResult(true); syncSource(); syncClean(); syncLinkUi();
  $('#ytSrcUrl').focus();
}
$('#ytSrcUrl').addEventListener('input', () => { syncLinkUi(); autoLoad(); });
$('#ytSrcUrl').addEventListener('keydown', e => {
  if (e.key === 'Enter') { const v = $('#ytSrcUrl').value; if (!linkFrom(v)) toast('Paste a YouTube, TikTok or Instagram link.'); else autoLoad(0); }
  if (e.key === 'Escape' && $('#ytSrcUrl').value) clearLink();
});
$('#ytSrcClear').addEventListener('click', clearLink);
syncLinkUi();

// Tab capture: the browser records this tab, we crop to the player
const cap = { stream: null, vid: null, crop: false };
async function startCapture(audio) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia)
    throw new Error(S.live
      ? 'This only works on a computer in Chrome or Edge. On a phone: save or screen-record the video, then upload it.'
      : 'This browser can’t record the YouTube player. Use Chrome or Edge on a computer, or download the video and upload it.');
  const frame = $('#ytWrap iframe');
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', frameRate: 30 },
    audio: audio ? { suppressLocalAudioPlayback: true } : false,   // record the sound without playing it out loud
    preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', systemAudio: 'exclude',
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
  if (!S.live) await ytPrime();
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
  if (S.src === 'yt') { const [x, y, rw, rh] = S.box || ytRect(); ctx.drawImage(cap.vid, x, y, rw, rh, 0, 0, w, h); }
  else ctx.drawImage(video, 0, 0, w, h);
}
function srcSize() {
  if (S.src === 'yt') { const r = S.box || ytRect(); return [Math.round(r[2]), Math.round(r[3])]; }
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
  S.frames.push(f); addThumb(f, S.frames.length - 1); if (window.unreelBgCapture) unreelBgCapture();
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

/* ---------- live: TikTok / Instagram, recorded while they play ---------- */
const AC = window.AudioContext || window.webkitAudioContext;
// Records the shared tab's sound as 16 kHz mono. Only keeps sound while .on is true.
function startPcm(stream, SR) {
  const ac = new AC();
  const src = ac.createMediaStreamSource(stream), sp = ac.createScriptProcessor(4096, 1, 1);
  const ratio = ac.sampleRate / SR, chunks = [];
  let pos = 0, total = 0, lvl = 0;
  const r = { on: false, base: 0, level: () => lvl };
  sp.onaudioprocess = e => {
    const x = e.inputBuffer.getChannelData(0);
    let q = 0; for (let i = 0; i < x.length; i += 8) q += x[i] * x[i];
    lvl = Math.sqrt(q / (x.length / 8));
    if (!r.on) { pos = 0; return; }
    const out = new Float32Array(Math.ceil((x.length - pos) / ratio));
    let k = 0;
    for (; pos < x.length && k < out.length; pos += ratio, k++) out[k] = x[Math.floor(pos)];
    pos -= x.length; total += k;
    chunks.push(out.subarray(0, k));
  };
  src.connect(sp); sp.connect(ac.destination);
  ac.resume();
  r.stop = () => {
    try { sp.disconnect(); src.disconnect(); ac.close(); } catch (_) {}
    const d = new Float32Array(total); let o = 0;
    for (const c of chunks) { d.set(c, o); o += c.length; }
    return d;
  };
  return r;
}
// Instagram's player has a header and likes bar. The video sits in a box with black side bars: find it.
function detectBox() {
  const [x, y, w, h] = ytRect();
  const W = 120, H = Math.max(10, Math.round(W * h / w));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(cap.vid, x, y, w, h, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const L = (i, j) => { const k = (j * W + i) * 4; return d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11; };
  const xl = Math.round(W * 0.04), xr = W - 1 - xl;
  let best = [0, 0], r0 = -1;
  for (let j = 0; j <= H; j++) {
    const dark = j < H && L(xl, j) < 30 && L(xr, j) < 30;
    if (dark && r0 < 0) r0 = j;
    if (!dark && r0 >= 0) { if (j - r0 > best[1] - best[0]) best = [r0, j]; r0 = -1; }
  }
  if (best[1] - best[0] < H * 0.3) return null;
  let c0 = W, c1 = -1;
  for (let j = best[0]; j < best[1]; j += 2) for (let i = xl; i <= xr; i++) if (L(i, j) > 8) { if (i < c0) c0 = i; if (i > c1) c1 = i; }
  if (c1 - c0 < W * 0.5) { c0 = xl; c1 = xr; }      // not sure where the picture ends: keep the full width
  const k = 1;   // keep a hair inside the edges
  return [x + w * (c0 + k) / W, y + h * (best[0] + k) / H, w * (c1 - c0 + 1 - 2 * k) / W, h * (best[1] - best[0] - 2 * k) / H];
}
function rebuildGrid() {
  $('#grid').innerHTML = '';
  S.frames.forEach((f, i) => addThumb(f, i));
  if (!S.frames.length) $('#gridHead').classList.add('hidden');
  refresh();
}
// Waits for the person to press play, then grabs screenshots (and records the sound) in real time.
// Returns the recorded audio (or null).
async function runLive(wantShots, wantTrans, onShots, onTrans) {
  const maxW = +$('#maxW').value, isTT = S.plat === 'tiktok', SR = 16000;
  const atrack = cap.stream.getAudioTracks()[0];
  const rec = wantTrans && atrack ? startPcm(new MediaStream([atrack]), SR) : null;
  if (wantTrans && !atrack) onTrans(0, 'No sound shared (turn on “Also share tab audio”)');
  const msg = 'Waiting for ▶';
  if (wantShots) onShots(0, msg);
  if (rec) onTrans(0, msg);
  recText('Press ▶ on the video', 'Unreel records it while it plays. You won’t hear it: the sound is recorded silently.');
  recView(true, 'Cancel');
  await sleep(300); await nextFrame(cap.vid); await sleep(200);
  S.box = S.plat === 'instagram' ? detectBox() : null;
  if (S.box) {                                       // Instagram: show only the video part, centered
    const R = ytRect(), [vw, vh] = recView.size;
    recView.box = [vh * (S.box[1] - R[1]) / R[3], vh * S.box[3] / R[3], vw * (S.box[0] - R[0]) / R[2], vw * S.box[2] / R[2]];
    recView.place(); await sleep(150); await nextFrame(cap.vid);
  }

  // 1) wait for play
  let startSig = signature(), wasSeen = true;
  const t0wait = performance.now();
  while (!S.cancel && !S.finish) {
    await nextFrame(cap.vid);
    // scrolling moves the picture: only compare while the player is fully on screen
    const seen = playerVisible();
    if (!seen) recTip('Make the window taller or zoom out (Ctrl/⌘ −) so the whole video fits.', 'warn');
    else if (!wasSeen) recTip('Unreel records it while it plays. You won’t hear it: the sound is recorded silently.');
    if (!seen) { wasSeen = false; await sleep(80); continue; }
    if (!wasSeen) { wasSeen = true; await sleep(300); startSig = signature(); continue; }
    if (isTT ? TT.state === 1 : diff(signature(), startSig) > 6 || (rec && rec.level() > 0.01)) break;
    if (performance.now() - t0wait > 300000) throw new Error('The video never started. Press ▶ on it after sharing the tab.');
    await sleep(60);
  }
  funTitle('shots'); recTip('Keep this tab open until it’s done.'); recView(true, 'Finish');
  if (S.onPlay) S.onPlay();
  const wall0 = performance.now();
  const now = isTT ? ttNow : () => (performance.now() - wall0) / 1000;
  if (rec) { rec.base = Math.max(0, now()); rec.on = true; }

  // 2) record while it plays
  const sens = +$('#sens').value, thr = 30 * (1 - sens / 100) + 2;
  const every = S.mode === 'interval' ? Math.max(0.5, +$('#interval').value || 3) : S.mode === 'count' ? 0.5 : 0;
  let last = null, lastT = -1e9, prevT = -1, nextT = 0, prevSig = null, lastMove = 0, lastSound = 0;
  while (!S.cancel && !S.finish) {
    await nextFrame(cap.vid);
    const t = now();
    if (isTT && (TT.state === 0 || (TT.dur && t >= TT.dur - 0.08))) break;
    if (t - prevT < 0.25) { await sleep(30); continue; }
    if (performance.now() - wall0 < 600) { await sleep(30); continue; }   // play button still fading out
    const seen = playerVisible();
    recTip(seen ? 'Keep this tab open until it’s done.' : 'Make the window taller or zoom out (Ctrl/⌘ −) so the whole video fits.', seen ? '' : 'warn');
    if (!seen) { if (rec && rec.level() > 0.004) lastSound = t; lastMove = t; prevT = t; prevSig = null; await sleep(60); continue; }
    prevT = t;
    const sig = signature();
    if (!prevSig || diff(sig, prevSig) > 1.2) lastMove = t;
    prevSig = sig;
    if (rec && rec.level() > 0.004) lastSound = t;
    // Instagram doesn't say when it ends: stop when picture and sound have both been still for a while
    if (!isTT && t > 3 && t - Math.max(lastMove, lastSound) > 2.5) break;
    if (t > 1800) break;
    if (wantShots) {
      let take;
      if (every) { take = t >= nextT; if (take) while (nextT <= t) nextT += every; }
      else take = !last || t - lastT >= 20 || (t - lastT >= 0.8 && diff(sig, last) > thr);
      if (take && S.frames.length < MAX_FRAMES * (S.mode === 'count' ? 4 : 1)) { await addFrame(t, maxW); last = sig; lastT = t; }
    }
    // Instagram doesn't say how long the video is: a curve that keeps moving but never rushes to the end
    const dur = isTT ? TT.dur : 0, p = dur ? Math.min(1, t / dur) : t / (t + 40);
    if (wantShots) onShots(p * 0.98, `${S.frames.length} so far · ${U.fmt(t)}${dur ? ' of ' + U.fmt(dur) : ''}`);
    if (rec) onTrans(0, `Listening… ${U.fmt(t)}`);
  }
  const pcm = rec ? rec.stop() : null;

  // 3) tidy up: drop what came after the end (Instagram's "watch again" screen), pick N for Exact count
  if (!isTT && !S.finish && lastSound > 0) {
    const cut = lastSound + 0.5, keep = S.frames.filter(f => f.t <= cut);
    S.frames.filter(f => f.t > cut).forEach(f => URL.revokeObjectURL(f.url));
    if (keep.length) S.frames = keep;
  }
  if (S.mode === 'count' && S.frames.length) {
    const n = Math.max(1, Math.round(+$('#count').value || 20));
    const endT = S.frames[S.frames.length - 1].t, pick = new Set();
    for (let i = 0; i < n; i++) {
      const want = endT * (i + 0.5) / n;
      let b = 0; S.frames.forEach((f, j) => { if (Math.abs(f.t - want) < Math.abs(S.frames[b].t - want)) b = j; });
      pick.add(b);
    }
    S.frames.forEach((f, j) => { if (!pick.has(j)) URL.revokeObjectURL(f.url); });
    S.frames = S.frames.filter((f, j) => pick.has(j));
  }
  rebuildGrid();
  if (!isTT) TT.dur = Math.max(TT.dur || 0, now());
  return pcm ? { data: pcm, base: rec.base, SR } : null;
}

function addThumb(f, i) {
  const b = document.createElement('button');
  b.className = 'thumb' + (f.on ? '' : ' gone');
  b.style.setProperty('--i', i % 12);
  const img = document.createElement('img'); img.src = f.url; img.alt = ''; img.loading = 'lazy';
  const sp = document.createElement('span'); sp.textContent = `${U.num(i + 1)} · ${U.fmt(f.t)}`;
  b.append(img, sp);
  b.addEventListener('pointerenter', () => sayAt(b, f.t));
  b.addEventListener('focus', () => sayAt(b, f.t));
  b.addEventListener('click', () => {               // click = remove it (Restore brings it back)
    if (!f.on) return;
    f.on = false; b.classList.add('leaving'); refresh();
    setTimeout(() => { if (!f.on) { b.classList.remove('leaving'); b.classList.add('gone'); } }, 220);
  });
  $('#grid').appendChild(b);
  $('#gridHead').classList.remove('hidden');
  refresh();
}
function restoreAll() {
  S.frames.forEach(f => f.on = true);
  $$('.thumb.gone, .thumb.leaving').forEach(t => { t.classList.remove('gone', 'leaving'); t.style.animation = 'none'; void t.offsetWidth; t.style.animation = ''; });
  refresh();
}
$('#restoreBtn').addEventListener('click', restoreAll);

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
    // keep the bar moving while YouTube answers, so it never looks stuck
    let cp = 0.1; onProgress(cp, 'Getting captions from YouTube…');
    const creep = setInterval(() => { cp += (0.9 - cp) * 0.06; onProgress(cp, 'Getting captions from YouTube…'); }, 200);
    const lang = $('#lang').value;
    let r, j;
    try {
      r = await fetch('/api/youtube?url=' + encodeURIComponent(S.ytUrl) + (lang ? '&lang=' + lang : ''));
      j = await r.json().catch(() => ({ error: 'Server not reachable.' }));
    } finally { clearInterval(creep); }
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
  if (b - a > 7200) throw new Error('Transcripts are limited to 2 hours of audio. Pick a shorter section (From / To in More options).');
  const s0 = Math.floor(a * SR), s1 = Math.min(data.length, Math.floor(b * SR));
  await transcribePcm(data, SR, s0, s1, 0, 'Auto (Whisper)', (f, t) => onProgress(0.1 + 0.9 * f, t));
}

// 16 kHz mono audio → 2-minute WAV parts → /api/transcribe → transcript. base = video time of sample 0.
async function transcribePcm(data, SR, s0, s1, base, source, report) {
  const lang = $('#lang').value, key = $('#groqKey').value.trim();
  const CH = 120 * SR;                               // 2 min ≈ 3.8 MB (fits Vercel's 4.5 MB limit)
  const total = Math.ceil((s1 - s0) / CH);
  const segs = [];
  for (let i = s0, n = 0; i < s1 && !S.cancel; i += CH, n++) {
    report(n / total, `Writing down every word… part ${n + 1} of ${total}`);
    const slice = data.subarray(i, Math.min(i + CH, s1));
    if (U.rms(slice) < 0.002) continue;               // skip silence
    const r = await fetch('/api/transcribe' + (lang ? '?lang=' + lang : ''), {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'audio/wav' }, key ? { 'x-groq-key': key } : {}),
      body: U.encodeWav(slice, SR),
    });
    const j = await r.json().catch(() => ({ error: 'Transcription server not reachable.' }));
    if (!r.ok || j.error) throw new Error(j.error || 'Transcription failed.');
    const offset = base + i / SR;
    (j.segments || []).forEach(s => { const t = (s.text || '').trim(); if (t) segs.push({ start: s.start + offset, end: s.end + offset, text: t }); });
  }
  const w = setTranscript(segs, '', source);
  report(1, w ? `✓ ${w.toLocaleString()} words` : 'No speech found');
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
/* ---------- recording view: the player alone on a black screen, the progress beside it ---------- */
const progHome = {};
function recText(title, tip, kind) {
  if (!$('#recPanel')) return;
  if (title != null) $('#rvTitle').textContent = title;
  if (tip != null) { $('#rvTip').textContent = tip; $('#rvTip').className = kind || ''; }
}
const recTip = (tip, kind) => recText(null, tip, kind);
// A little personality while it works: the title changes every few seconds
const FUN = {
  shots: ['Unreeling…', 'Rolling film…', 'Spooling frames…', 'Freeze-framing…', 'Snipping stills…', 'Catching the good parts…', 'Developing the film…', 'Flipping through frames…', 'Reeling it in…', 'Picking the best shots…', 'Director’s cut in progress…'],
  trans: ['Writing it all down…', 'Listening closely…', 'Taking notes…', 'Typing every word…', 'Adding the subtitles…', 'Wrapping it up…'],
};
let funTimer = 0;
function funTitle(kind) {
  clearInterval(funTimer);
  if (!kind) return;
  const list = FUN[kind];
  let i = Math.floor(Math.random() * list.length);
  const next = () => recText(list[i++ % list.length]);
  next(); funTimer = setInterval(next, 3500);
}
function recView(on, button) {
  const w = $('#ytWrap'), p = $('#progress');
  if (on && !$('#recPanel')) {
    const r = w.getBoundingClientRect();
    recView.css = w.style.cssText; recView.size = [r.width, r.height]; recView.box = null;
    const hold = document.createElement('div'); hold.id = 'ytHold'; hold.style.cssText = `height:${r.height}px;margin-top:14px`;
    w.before(hold);
    const back = document.createElement('div'); back.id = 'recBack'; document.body.appendChild(back);
    const panel = document.createElement('div'); panel.id = 'recPanel';
    panel.innerHTML = '<b id="rvTitle"></b><p id="rvTip"></p>';
    progHome.parent = p.parentNode; progHome.next = p.nextSibling;
    panel.appendChild(p);
    const stop = document.createElement('button'); stop.className = 'btn ghost'; stop.id = 'rvStop';
    stop.addEventListener('click', () => $('#cancelBtn').click());
    panel.appendChild(stop);
    document.body.appendChild(panel);
    w.classList.add('rec'); document.body.classList.add('recording');
    recView.place(); addEventListener('resize', recView.place);
  } else if (!on && $('#recPanel')) {
    funTitle(null);
    removeEventListener('resize', recView.place);
    progHome.parent.insertBefore(p, progHome.next);
    ['#recPanel', '#recBack', '#ytHold'].forEach(s => $(s).remove());
    w.classList.remove('rec'); document.body.classList.remove('recording');
    w.style.cssText = recView.css || '';
  }
  if (button && $('#rvStop')) $('#rvStop').textContent = button;
}
// Center the player (for Instagram: just the video part, the rest is hidden) with the panel beside it
recView.place = () => {
  const w = $('#ytWrap'), panel = $('#recPanel'); if (!panel) return;
  const [vw, vh] = recView.size, b = recView.box;          // b = visible part [top, height] inside the player
  const showTop = b ? b[0] : 0, showH = b ? b[1] : vh, cl = b ? 3 : 0, cr = b ? 3 : 0;   // full width (black side bars blend in), just hide the player's border
  const pw = 300, gap = 40, side = innerWidth >= vw + gap + pw + 48;
  const left = side ? (innerWidth - vw - gap - pw) / 2 : (innerWidth - vw) / 2;
  const top = side ? (innerHeight - showH) / 2 - showTop : 24 - showTop;
  Object.assign(w.style, { position: 'fixed', left: left + 'px', top: top + 'px', width: vw + 'px', height: vh + 'px', margin: '0', maxWidth: 'none', zIndex: 31,
    clipPath: b ? `inset(${showTop + 3}px ${cr}px ${vh - showTop - showH + 3}px ${cl}px round 12px)` : '' });
  Object.assign(panel.style, side
    ? { left: left + vw + gap + 'px', top: innerHeight / 2 + 'px', width: pw + 'px', transform: 'translateY(-50%)' }
    : { left: left + 'px', top: 24 + showH + 20 + 'px', width: vw + 'px', transform: 'none' });
};
// Is the part of the player we record fully on screen (not under the header)?
function playerVisible() {
  const f = $('#ytWrap iframe'); if (!f) return true;
  const r = f.getBoundingClientRect();
  let top = r.top, bot = r.bottom;
  if (S.box && cap.vid) { const R = ytRect(); top = r.top + r.height * (S.box[1] - R[1]) / R[3]; bot = top + r.height * S.box[3] / R[3]; }
  return top >= -1 && bot <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1;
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
  let wantShots = $('#wantShots').checked, wantTrans = $('#wantTrans').checked;
  if (!wantShots && !wantTrans) return toast('Pick screenshots, transcript, or both.');
  resetResult(true);
  S.busy = true; S.cancel = false; S.blackRun = 0; syncLinkUi();
  const runStart = performance.now();
  track('unreel_started', { source: srcName(), mode: S.mode, screenshots: wantShots, transcript: wantTrans, clean: S.src === 'yt' && !S.live && $('#ytClean').checked });
  $('#goBtn').disabled = true; $('#cancelBtn').classList.remove('hidden');
  $('#progress').classList.remove('hidden'); $('#result').classList.remove('hidden');
  $('#zipBtn').disabled = true; $('#doneTitle').textContent = 'Working on it…'; $('.done').classList.remove('ready');
  $('#tool').classList.add('working');

  // overall progress: screenshots count most, the transcript only a little (it waits until the end)
  const prog = { shots: wantShots ? 0 : null, trans: wantTrans ? 0 : null };
  const weight = { shots: 1, trans: wantShots ? 0.06 : 1 };
  // The bar is driven by time, not by screenshots: it never stops, moves fast at first and keeps
  // slowing down (speed ∝ what's left), aiming at an estimate of the whole job. It only reaches the
  // end when everything, transcript included, is done.
  const fill = $('#pfill'); fill.style.transition = 'none'; fill.style.width = '0%';
  let shown = 0, raf = 0, last = 0, t0 = null, finished = false;
  const real = () => { let s = 0, n = 0; for (const k in prog) if (prog[k] != null) { s += prog[k] * weight[k]; n += weight[k]; } return n ? s / n : 0; };
  const estimate = e => {                              // seconds the whole job will take
    if (S.src === 'yt' && S.live && !TT.dur) return Math.max(60, e * 1.3) + 8;   // Instagram: length unknown
    const r = real();
    if (r > 0.08) return e / r;
    return S.src === 'yt' && S.live ? TT.dur * 1.08 + 6 : S.src === 'yt' ? 40 : Math.max(8, (S.duration || 60) * 0.05);
  };
  const tick = now => {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    if (t0 != null) {
      const e = (now - t0) / 1000, rem = Math.max(estimate(e) - e, 1.5);
      const cap = finished ? 1 : 0.985, k = finished ? 6 : 1.6 / rem;
      shown += (cap - shown) * Math.min(1, k * dt);
      const r = real() * 0.96;                         // catch up if the real work is far ahead
      if (!finished && r > shown) shown += (r - shown) * Math.min(1, 3 * dt);
      fill.style.width = (shown * 100).toFixed(2) + '%';
      if (S.busy) tabTitle(Math.floor(shown * 100) + '% · Unreel');
    }
    raf = finished && shown > 0.999 ? 0 : requestAnimationFrame(tick);
  };
  const paint = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const startClock = () => { if (t0 == null) t0 = performance.now(); paint(); };
  S.onPlay = startClock;
  if (!(S.src === 'yt' && S.live)) startClock();      // link videos start the clock when ▶ is pressed
  if (S.src === 'file') setTimeout(() => $('#progress').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  stepUI('stepShots', wantShots ? 'run' : 'skip', wantShots ? 'Starting…' : 'Skipped');
  stepUI('stepTrans', wantTrans ? 'run' : 'skip', wantTrans ? 'Waiting…' : 'Skipped');
  paint();

  // TikTok / Instagram: record the tab (picture + sound) while the person plays the video
  if (S.src === 'yt' && S.live) {
    S.finish = false; $('#cancelBtn').textContent = 'Finish';
    recView(true, 'Cancel'); recText('Getting ready…', 'Pick “This tab” when your browser asks.');
    let rec = null, failed = false;
    try {
      await startCapture(wantTrans);
      rec = await runLive(wantShots, wantTrans,
        (p, t) => { prog.shots = p; stepUI('stepShots', 'run', t); paint(); },
        (p, t) => { prog.trans = p; stepUI('stepTrans', 'run', t); paint(); });
    } catch (e) {
      failed = true;
      const msg = e.name === 'NotAllowedError' ? 'Tab sharing was cancelled' : e.message === BLACK_HELP ? 'The recording came out black' : e.message;
      if (wantShots) stepUI('stepShots', 'err', msg);
      if (wantTrans) { stepUI('stepTrans', 'err', 'Couldn’t get it'); tStatus(e.message, true); }
      if (e.message === BLACK_HELP) toast(BLACK_HELP);
    } finally {
      stopCapture(); S.box = null;
      const f = $('#ytWrap iframe'); if (f) f.src = f.src;   // stop the player (its sound would come back now)
      if (!failed && wantTrans) { funTitle('trans'); recTip('Almost done.'); recView(true, 'Stop'); } else recView(false);
    }
    if (!failed && wantShots) stepUI('stepShots', S.frames.length ? 'ok' : 'err', S.frames.length ? `✓ ${S.frames.length} screenshots` : 'No screenshots');
    prog.shots = wantShots ? 1 : null; paint();
    if (!failed && wantTrans) {
      try {
        if (!rec || U.rms(rec.data) < 0.0005) throw new Error('No sound was recorded. When your browser asks to share the tab, keep “Also share tab audio” turned on.');
        await transcribePcm(rec.data, rec.SR, 0, rec.data.length, rec.base, 'Tab audio (Whisper)',
          (f, t) => { prog.trans = f; stepUI('stepTrans', 'run', t); paint(); });
        stepUI('stepTrans', 'ok', $('#stepTrans span').textContent);
      } catch (e) { stepUI('stepTrans', 'err', 'Couldn’t get it'); tStatus(e.message, true); }
    }
    prog.trans = wantTrans ? 1 : null; paint();
    wantShots = wantTrans = false;          // skip the normal paths below
    $('#cancelBtn').textContent = 'Stop';
  }

  // YouTube: the tab recording must start right away (the browser only allows it straight after a click)
  if (wantShots && S.src === 'yt') {
    recView(true, 'Stop'); recText('Getting ready…', 'Pick “This tab” when your browser asks.');
    try { await startCapture(); funTitle('shots'); recTip('Keep this tab open until it’s done.'); }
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
  finished = true; startClock(); await sleep(450);    // let the bar glide to 100%
  const inView = !!$('#recPanel');
  recView(false); S.onPlay = null;
  S.busy = false; syncLinkUi();
  $('#cancelBtn').classList.add('hidden');
  $('#tool').classList.remove('working');
  syncSource(); refresh();
  const ok = S.frames.length || S.segments.length || S.plain;
  $('#doneTitle').textContent = S.cancel ? 'Stopped. Here’s what you have so far' : ok ? 'Your folder is ready' : 'Nothing came out';
  $('.done').classList.toggle('ready', !!ok);
  if (ok && !S.cancel) tabTitle('✓ Folder ready · Unreel', true);
  else tabTitle(null);
  if (ok) setTimeout(() => $('#zipBtn').scrollIntoView({ behavior: inView ? 'instant' : 'smooth', block: 'center' }), inView ? 0 : 80);
  if (ok) $('#zipBtn').focus({ preventScroll: true });
  track('unreel_finished', {
    source: srcName(), result: S.cancel ? 'stopped' : ok ? 'ok' : 'nothing',
    screenshots: S.frames.length, transcript_lines: S.segments.length, transcript: S.tsource || 'none',
    shots_error: $('#stepShots').classList.contains('err') ? $('#stepShots span').textContent.slice(0, 80) : '',
    transcript_error: $('#stepTrans').classList.contains('err') ? $('#transStatus').textContent.slice(0, 80) : '',
    seconds: Math.round((performance.now() - runStart) / 1000), video_seconds: Math.round(S.duration || 0),
  });
}
/* ---------- small satisfying bits ---------- */
// 1. Progress in the tab title, so people can switch tabs and still see it
const BASE_TITLE = document.title;
let titleShown = '', titleTimer = 0;
function tabTitle(t, sticky) {
  clearTimeout(titleTimer);
  if (!t) { document.title = BASE_TITLE; titleShown = ''; return; }
  if (t !== titleShown) { document.title = titleShown = t; }
  if (sticky) {                         // "✓ Folder ready" stays until they come back to the tab
    const back = () => { titleTimer = setTimeout(() => tabTitle(null), 2500); };
    if (document.hidden) document.addEventListener('visibilitychange', function v() { if (!document.hidden) { document.removeEventListener('visibilitychange', v); back(); } });
    else titleTimer = setTimeout(() => tabTitle(null), 5000);
  }
}

// 2. Dragging a video over the page: the drop box wakes up, and a drop anywhere works
let dragDepth = 0;
const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
const canDrop = () => !S.busy && !$('#drop').classList.contains('hidden');
addEventListener('dragenter', e => { if (!hasFiles(e) || !canDrop()) return; dragDepth++; $('#drop').classList.add('armed'); });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop').classList.remove('armed'); });
addEventListener('dragover', e => { if (hasFiles(e) && canDrop()) e.preventDefault(); });
addEventListener('drop', e => {
  dragDepth = 0; $('#drop').classList.remove('armed');
  if (!hasFiles(e) || !canDrop() || drop.contains(e.target)) return;
  e.preventDefault();
  const f = e.dataTransfer.files[0]; if (f) loadFile(f);
});

// 5. Hover a screenshot: what was said at that moment
function sayAt(b, t) {
  if (!S.segments.length) { b.removeAttribute('data-say'); return; }
  let best = null;
  for (const s of S.segments) { if (s.start <= t + 0.5) best = s; else break; }
  if (best && t - (best.end ?? best.start) > 4) best = null;
  if (best && best.text.trim()) b.setAttribute('data-say', '“' + best.text.trim() + '”'); else b.removeAttribute('data-say');
}
$('#goBtn').addEventListener('click', run);
$('#cancelBtn').addEventListener('click', () => { if (S.src === 'yt' && S.live && !S.finish) S.finish = true; else S.cancel = true; });

/* ---------- 4. export ---------- */
function refresh() {
  if (typeof shareReady !== 'undefined' && !$('#zipBtn').classList.contains('packing')) shareReady = null;
  const on = S.frames.filter(f => f.on).length;
  $('#frameCount').textContent = `${on} screenshot${on === 1 ? '' : 's'} in the folder`;
  const removed = S.frames.length - on;
  $('#restoreBtn').textContent = `Restore ${removed} removed`;
  $('#restoreBtn').classList.toggle('hidden', !removed);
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
    $$('#pack button').forEach(b => { b.classList.toggle('on', b.dataset.v === S.pack); b.setAttribute('aria-pressed', b.dataset.v === S.pack); });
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

/* How the folder leaves the page:
   phone  → the share menu (send straight to ChatGPT / Claude / Gemini, or Save to Files)
   computer with Chrome/Edge → a real folder, saved where the user picks
   anything else → a .zip download */
const SAVE = (() => {
  const phone = matchMedia('(pointer:coarse)').matches && innerWidth < 900;
  try { if (phone && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.txt', { type: 'text/plain' })] })) return 'share'; } catch (_) {}
  if (!phone && 'showDirectoryPicker' in window) return 'folder';
  return 'zip';
})();
const SAVE_LABEL = { share: '↑  Save or send to AI', folder: '↓  Save folder', zip: '↓  Download folder (.zip)' }[SAVE];
$('#zipBtn').textContent = SAVE_LABEL;

// Build every file of the folder. flat = no subfolders (for the share menu: AI apps take loose files)
async function buildFiles(flat) {
  const folder = U.folderName($('#folderName').value || S.title);
  const frames = S.frames.filter(f => f.on).map((f, i) => ({ t: f.t, blob: f.blob, name: `${U.num(i + 1)}_${U.fmtFile(f.t)}.jpg` }));
  // Screenshots as single images, sheets (grids), or both. Phone apps take about 20 files, so lots of screenshots go as sheets.
  let pack = frames.length > 1 ? S.pack : 'shots';
  if (flat && pack !== 'shots') pack = 'sheets';
  if (flat && pack === 'shots' && frames.length > 18) pack = 'sheets';
  const wantSheets = pack !== 'shots', wantFrames = pack !== 'sheets';
  const fdir = flat ? '' : 'frames/', sdir = flat ? '' : 'sheets/';
  const files = wantFrames ? frames.map(f => ({ path: `${fdir}${f.name}`, data: f.blob })) : [];
  const sheetName = i => `${sdir}sheet_${String(i + 1).padStart(2, '0')}.jpg`;
  let per = 9;
  if (wantSheets) {
    const sh = await makeSheets(frames); per = sh.per;
    sh.blobs.forEach((b, i) => files.push({ path: sheetName(i), data: b }));
  }
  const refs = frames.map((f, i) => wantFrames ? `${fdir}${f.name}` : sheetName(Math.floor(i / per)));

  const hasTranscript = !!(S.segments.length || S.plain);
  const [start, end] = S.duration ? getRange() : [0, 0];
  const groups = U.assign(frames, S.segments);
  const notes = $('#notes').value.trim();

  files.unshift({ path: flat ? 'README_for_AI.txt' : 'README_for_AI.md', data: U.buildReadme({
    title: S.title || folder, fileName: S.src === 'yt' ? S.ytUrl : (S.file && S.file.name), duration: S.duration, start, end,
    frames, groups, segments: S.segments, plain: S.plain, notes,
    transcriptSource: S.tsource, sheets: wantSheets, pack, refs, perSheet: per, hasTranscript,
  }) });
  if (hasTranscript) files.push({ path: 'transcript.txt', data: U.transcriptText(S.segments, S.plain) });
  if (!flat) files.push({ path: 'timeline.json', data: JSON.stringify({
    title: S.title || folder, duration: S.duration, notes,
    screenshots: frames.map((f, i) => ({ n: i + 1, time: +f.t.toFixed(2), file: refs[i], said: (groups[i] || []).map(s => s.text).join(' ') })),
    transcript: S.segments.length ? S.segments.map(s => ({ start: +s.start.toFixed(2), end: +(s.end || s.start).toFixed(2), text: s.text })) : S.plain,
  }, null, 2) });
  return { folder, files, pack, count: frames.length, hasTranscript };
}

function aiPrompt() {
  const notes = $('#notes').value.trim();
  return 'I’m sharing screenshots and the transcript of a video. Read README_for_AI first. It has the full timeline and matches each screenshot to what is being said at that moment.' + (notes ? '\n\n' + notes : '');
}

const MIME = { jpg: 'image/jpeg', txt: 'text/plain', md: 'text/markdown', json: 'application/json' };
const toFile = f => new File([f.data], f.path.split('/').pop(), { type: MIME[f.path.split('.').pop()] || 'application/octet-stream' });

// Save into a folder the user picks (Chrome / Edge on a computer). Never overwrites: "video", "video (2)", …
async function writeFolder(root, name, files) {
  let dir, n = 1;
  for (;;) {
    const nm = n === 1 ? name : `${name} (${n})`;
    try { await root.getDirectoryHandle(nm); n++; continue; } catch (_) {}
    dir = await root.getDirectoryHandle(nm, { create: true }); break;
  }
  for (const f of files) {
    const parts = f.path.split('/'); let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await w.write(f.data); await w.close();
  }
  return dir.name;
}

// The save place is picked once, then remembered: next time Chrome only asks "Allow on every visit?"
// (or nothing at all once that is allowed), and the folder goes straight there.
const DIR_DB = () => new Promise((ok, no) => { const r = indexedDB.open('unreel', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function dirGet() { try { const db = await DIR_DB(); return await new Promise(ok => { const q = db.transaction('kv').objectStore('kv').get('saveDir'); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (_) { return null; } }
async function dirSet(h) { try { const db = await DIR_DB(); db.transaction('kv', 'readwrite').objectStore('kv').put(h, 'saveDir'); } catch (_) {} }
async function saveDir() {
  const saved = await dirGet();
  if (saved) {
    const opts = { mode: 'readwrite' };
    if (await saved.queryPermission(opts) === 'granted' || await saved.requestPermission(opts) === 'granted') return saved;
  }
  toast('Pick where your folders go (Downloads is a good choice). Unreel remembers it.');
  const h = await showDirectoryPicker({ id: 'unreel', mode: 'readwrite', startIn: 'downloads' });
  dirSet(h); return h;
}

let shareReady = null; // phone: files built, waiting for a second tap (the share menu needs a fresh tap)
async function exportZip() {
  const btn = $('#zipBtn');
  if (btn.classList.contains('packing')) return;
  let root = null, savedAs = '';
  // the folder picker and the share menu must open right after the tap, before any slow work
  if (SAVE === 'folder') {
    try { root = await saveDir(); }
    catch (e) { if (e.name === 'AbortError') return; root = null; }
  }
  if (SAVE === 'share' && shareReady) return shareNow(btn);
  btn.disabled = true; btn.classList.remove('saved'); btn.classList.add('packing');
  btn.innerHTML = '<span class="dlIcon" aria-hidden="true">↓</span>Packing your folder…';
  try {
    if (SAVE === 'share') {
      const b = await buildFiles(true);
      shareReady = { ...b, list: b.files.map(toFile) };
      btn.classList.remove('packing'); btn.disabled = false;
      return shareNow(btn);
    }
    const b = await buildFiles(false);
    if (root) {
      const name = await writeFolder(root, b.folder, b.files);
      savedAs = `Saved to ${root.name || 'your folder'}`;
      toast(`Saved “${name}”. Drag the files into your AI.`);
    } else {
      const zip = await U.makeZip(b.files.map(f => ({ ...f, path: `${b.folder}/${f.path}` })));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zip); a.download = b.folder + '.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      savedAs = 'Saved to Downloads';
      toast('Unzip it and drop the files into your AI.');
    }
    track('folder_downloaded', { source: srcName(), as: b.pack, screenshots: b.count, transcript: b.hasTranscript, how: root ? 'folder' : 'zip' });
  } catch (e) {
    toast('Export failed: ' + e.message);
  }
  btn.classList.remove('packing');
  if (savedAs) await showSaved(btn, savedAs);
  btn.textContent = SAVE_LABEL; refresh();
}

async function shareNow(btn) {
  const r = shareReady;
  try {
    await navigator.share({ files: r.list, title: r.folder, text: aiPrompt() });
    shareReady = null;
    track('folder_downloaded', { source: srcName(), as: r.pack, screenshots: r.count, transcript: r.hasTranscript, how: 'share' });
    await showSaved(btn, 'Sent');
    btn.textContent = SAVE_LABEL; refresh();
  } catch (e) {
    if (e.name === 'AbortError') { btn.textContent = SAVE_LABEL; return; } // closed the menu: keep the files ready
    if (e.name === 'NotAllowedError') { btn.textContent = '↑  Ready. Tap to send'; return; } // the tap expired while packing
    shareReady = null; toast('Couldn’t open the share menu: ' + e.message); btn.textContent = SAVE_LABEL; refresh();
  }
}

async function showSaved(btn, text) {
  btn.classList.add('saved');
  btn.innerHTML = `<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>${text}`;
  await sleep(2200);
  btn.classList.remove('saved');
}
$('#zipBtn').addEventListener('click', exportZip);
['#notes', '#folderName'].forEach(id => $(id).addEventListener('input', () => { shareReady = null; }));

$('#copyBtn').addEventListener('click', async () => {
  const p = aiPrompt();
  try { await navigator.clipboard.writeText(p); toast('Prompt copied.'); track('prompt_copied'); }
  catch (_) { toast('Couldn’t copy on this browser.'); }
});

refresh();
