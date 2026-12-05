<div align="center">

<a href="https://www.useunreel.com"><img src=".github/assets/header.png" alt="Unreel: Video in. Folder out." width="100%"></a>

<h3>Turn any video into the screenshots that matter + the full transcript,<br>packed in one folder Claude, ChatGPT or Gemini can read.</h3>

Free · no sign-up · your video never leaves your device

<br>

<a href="https://www.useunreel.com"><img src=".github/assets/btn-try.png" height="62" alt="Try Unreel free"></a>
<a href="#how-it-works"><img src=".github/assets/btn-how.png" height="62" alt="How it works"></a>
<a href="#run-it-yourself"><img src=".github/assets/btn-run.png" height="62" alt="Run it yourself"></a>

<br><br>

<a href="https://www.useunreel.com"><img src="https://img.shields.io/badge/live-useunreel.com-ffffff?style=flat-square&labelColor=000000&color=ffffff" alt="Live"></a>
<img src="https://img.shields.io/badge/price-free-ffffff?style=flat-square&labelColor=000000&color=ffffff" alt="Free">
<img src="https://img.shields.io/badge/sign--up-none-ffffff?style=flat-square&labelColor=000000&color=ffffff" alt="No sign-up">
<img src="https://img.shields.io/badge/video%20uploads-never-ffffff?style=flat-square&labelColor=000000&color=ffffff" alt="Video never uploaded">
<br>
<img src="https://img.shields.io/badge/works%20with-Claude%20·%20ChatGPT%20·%20Gemini-ffffff?style=flat-square&labelColor=000000&color=ffffff" alt="Works with">
<img src="https://img.shields.io/badge/stack-vanilla%20JS-ffffff?style=flat-square&labelColor=000000&color=ffffff" alt="Vanilla JS">
<a href="https://github.com/Silveredgar2978/unreel/stargazers"><img src="https://img.shields.io/github/stars/Silveredgar2978/unreel?style=flat-square&labelColor=000000&color=ffffff&logo=github&logoColor=white" alt="Stars"></a>

<br>

[How it works](#how-it-works) · [The folder](#whats-in-the-folder) · [Use cases](#use-cases) · [Privacy](#privacy) · [Under the hood](#under-the-hood) · [Run it yourself](#run-it-yourself)

<br>

<a href="https://www.useunreel.com"><img src=".github/assets/demo.gif" alt="Unreel demo" width="100%"></a>

</div>

<br>

<a name="how-it-works"></a>
<img src=".github/assets/sec-how.png" alt="Video in, folder out" width="100%">

<p align="center">AI chats can read images and text, but they can't watch a video.<br>Unreel turns the video into what they <i>can</i> read.</p>

<img src=".github/assets/card1.jpg" alt="Drop any video" width="100%">

<p align="center">Drop an mp4, mov or webm. Screenshots are made right in your browser.</p>

<img src=".github/assets/card2.jpg" alt="Or paste a link" width="100%">

<p align="center">Paste a YouTube, TikTok or Instagram Reels link and it loads by itself.</p>

<img src=".github/assets/card3.jpg" alt="Gets the screenshots that matter" width="100%">

<p align="center">Smart mode only grabs a screenshot when the scene changes,<br>then packs them 9 per image so you hit the AI's upload limit less.</p>

<img src=".github/assets/card4.jpg" alt="Grabs the full transcript" width="100%">

<p align="center">Every word, with timestamps, matched to the screenshot on screen at that moment.</p>

<img src=".github/assets/card5.jpg" alt="Packs it in one folder" width="100%">

<p align="center">One download. Screenshots, transcript and a guide that tells the AI how to read it.</p>

<img src=".github/assets/card6.jpg" alt="Send it to any AI" width="100%">

<p align="center">Drop the folder into Claude, ChatGPT or Gemini. Now it can "watch" the video.</p>

<br>

<a name="whats-in-the-folder"></a>

## What's in the folder

```
my-video/
├── README_for_AI.md   ← every screenshot matched to what's said at that moment
├── frames/            ← 001_00m03s.jpg, 002_00m11s.jpg …
├── sheets/            ← optional: 9 screenshots per image (fewer uploads)
├── transcript.txt     ← the full transcript, nothing cut
└── timeline.json      ← the same timeline, as data
```

<table>
<tr>
<td width="50%" valign="top"><b>Screenshots, 3 ways.</b><br><i>Smart</i> (only when the scene changes), <i>Every X seconds</i>, or an <i>Exact count</i>. Pick a section with From / To.</td>
<td width="50%" valign="top"><b>Transcript, 3 ways.</b><br>Automatic (Groq Whisper), YouTube captions, or paste your own: plain text, timestamps, .srt or .vtt.</td>
</tr>
<tr>
<td width="50%" valign="top"><b>You choose what goes in.</b><br>Click a screenshot to remove it. <i>Restore</i> brings it back.</td>
<td width="50%" valign="top"><b>Sheets.</b><br>9 screenshots per image, recommended from 9 up, since most AIs limit images per message.</td>
</tr>
</table>

<br>

<a name="use-cases"></a>
<img src=".github/assets/sec-uses.png" alt="Made for real life" width="100%">

<p align="center">Anything you'd otherwise have to pause, rewind and screenshot by hand.</p>

<img src=".github/assets/uses.png" alt="Use cases: study, work, creators, code, research, shopping" width="100%">

<br>

<a name="privacy"></a>
<img src=".github/assets/sec-private.png" alt="Private by default" width="100%">

<table>
<tr>
<td width="33%" valign="top"><b>On your device.</b><br>Screenshots are made in your browser. Your video is never uploaded.</td>
<td width="33%" valign="top"><b>Audio only.</b><br>Only the audio is sent, and only for the automatic transcript.</td>
<td width="33%" valign="top"><b>No accounts.</b><br>Anonymous usage stats, no cookies, no names, no emails. <a href="https://www.useunreel.com/privacy.html">Privacy</a></td>
</tr>
</table>

<br>

<a name="under-the-hood"></a>
<img src=".github/assets/sec-hood.png" alt="Under the hood" width="100%">

Plain HTML, CSS and JavaScript. No build step. Hosted on Vercel.

| Path | What it is |
|---|---|
| `index.html`, `style.css` | The page and its design |
| `app.js` | Loading videos, screenshots, transcript, export |
| `lib.js` | Helpers: transcript parsing, README builder, zip maker |
| `bg.js` | The interactive frame-grid background |
| `api/transcribe.js` | Sends audio to Groq Whisper |
| `api/youtube.js` | Gets YouTube captions |
| `api/link.js` | Resolves TikTok short links and titles |
| `api/admin.js`, `admin.*` | Private stats page (password protected) |
| `api/_guard.js` | Shared abuse protection for the API |
| `guides/` | SEO guides |

<a name="run-it-yourself"></a>

## Run it yourself

```bash
npm i -g vercel
cp .env.example .env     # add your keys
vercel dev               # http://localhost:3000
```

| Variable | Needed for |
|---|---|
| `GROQ_API_KEY` | Automatic transcripts ([console.groq.com/keys](https://console.groq.com/keys)) |
| `SUPADATA_API_KEY` | Optional backup when YouTube blocks caption requests |
| `ADMIN_PASSWORD` | The `/admin` stats page (16+ characters) |
| `POSTHOG_PERSONAL_KEY` | The `/admin` stats page (read-only PostHog key) |

## Security

See [SECURITY.md](SECURITY.md). Found something? Please report it privately, not in a public issue.

<br>

<div align="center">

<a href="https://www.useunreel.com"><img src=".github/assets/btn-try.png" height="62" alt="Try Unreel free"></a>

<br><br>

<sub>Made by Silver 🎬→📁</sub>

</div>
