<div align="center">

# ◉ UNREEL

**Video in. Folder out.**

Turn any video into the screenshots that matter + the full transcript,<br>packed in one folder Claude, ChatGPT or Gemini can read.

[**useunreel.com**](https://www.useunreel.com) · free · no sign-up



https://github.com/user-attachments/assets/9de01063-cbdb-463e-9b9d-a69c96fc58a9



</div>

---

## Why

AI chats can read images and text, but they can't watch a video. Unreel turns the video into what they *can* read: the key frames, each one matched to what was said at that moment.

## How it works

1. **Drop a video** (mp4, mov, webm) or **paste a link** (YouTube, TikTok, Instagram).
2. **Press "Unreel it".** It grabs the screenshots that matter and writes down every word, with timestamps.
3. **Download the folder** and give it to any AI.

```
my-video/
├── README_for_AI.md   ← every screenshot matched to what's said at that moment
├── frames/            ← 001_00m03s.jpg, 002_00m11s.jpg …
├── sheets/            ← optional: 9 screenshots per image (fewer uploads)
├── transcript.txt     ← the full transcript, nothing cut
└── timeline.json      ← the same timeline, as data
```

## Features

- **Screenshots, 3 ways:** *Smart* (only when the scene changes), *Every X seconds*, or an *Exact count*.
- **Pick a section** with From / To.
- **Click a screenshot to remove it.** "Restore" brings it back.
- **Transcript, 3 ways:** automatic (Groq Whisper), YouTube captions, or paste your own (plain text, timestamps, .srt, .vtt).
- **Sheets:** combines 9 screenshots per image, recommended from 9 screenshots up (most AIs limit images per message).
- **Links:** YouTube, TikTok and Instagram (on a computer, in Chrome or Edge).

## Privacy

- Screenshots are made **on your device**. Your video is never uploaded.
- Only the **audio** is sent, and only for the automatic transcript.
- Anonymous usage stats (PostHog): no cookies, no names, no emails. See [privacy](https://www.useunreel.com/privacy.html).

## Tech

Plain HTML, CSS and JavaScript, no build step. Hosted on Vercel.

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

## Run it yourself

```bash
npm i -g vercel
cp .env.example .env     # add your keys
vercel dev               # http://localhost:3000
```

### Environment variables

| Name | Needed for |
|---|---|
| `GROQ_API_KEY` | Automatic transcripts ([console.groq.com/keys](https://console.groq.com/keys)) |
| `SUPADATA_API_KEY` | Optional backup when YouTube blocks caption requests |
| `ADMIN_PASSWORD` | The `/admin` stats page (16+ characters) |
| `POSTHOG_PERSONAL_KEY` | The `/admin` stats page (read-only PostHog key) |

## Security

See [SECURITY.md](SECURITY.md). Found something? Please report it privately, not in a public issue.

---

<div align="center">

Made by Silver 🎬→📁

</div>
