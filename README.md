# Let's Jam

**Voice-first remote rehearsal room for a Christmas party band**, powered by **Gemini 4 Live**, **Tone.js**, and **Google Cloud Run**.

---

## The Problem

A group of friends (keys, guitar, drums, soprano, alto) wants to play **Jingle Bells** together at their Christmas party in 3 weeks—but nobody shares a free evening, and internet latency makes live synchronized jamming impossible.

**Let's Jam** turns remote band practice into an **asynchronous, voice-coached rehearsal room**:
1. Everyone rehearses on their own schedule against the same transposed guide track (tempo, key, section loops, scrolling chords & lyrics).
2. **Coach Noel** (powered by **Gemini 4 Live**) listens hands-free, adjusts tempo/key/loops by voice, records takes, and gives concise, trustworthy pitch & timing feedback.
3. Approved takes layer together in lockstep inside the **Band Mix** so the band can hear the full arrangement come together before party night.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Mobile-Friendly React SPA (Tone.js + Web Audio)"]
    UI["Room / Rehearse / Mix UI\n+ Approve Take Safety Card"]
    GT["Tone.js Guide Track\n(Tempo, Key, Loops, Playhead)"]
    PD["Autocorrelation Pitch\n& Timing Detector"]
    MIX["Lockstep Layered\nBand Mix Player"]
  end

  subgraph Server["Node 22 + Express + ws Server (Google Cloud Run)"]
    API["REST API\n/api/rooms, /takes, /review, /approve"]
    WS_LIVE["/ws/live\nGemini 4 Live Bridge"]
    WS_LYRIA["/ws/lyria\nLyria RealTime Proxy"]
    STORE["Room & Take Store\n(/tmp disk + optional Firestore/GCS)"]
  end

  subgraph GoogleAI["Google AI Models"]
    LIVE["Gemini 4 Live (gemini-4-live)\nNative Audio, Barge-In, MINIMAL thinking"]
    REV["Gemini 4 (gemini-4-hydrogen)\nMEDIUM thinking Dual-Agreement Review"]
    LYRIA["Lyria RealTime\n(models/lyria-realtime-exp)"]
  end

  UI <--> GT
  UI <--> PD
  UI <--> MIX
  UI <-->|"16kHz / 24kHz PCM + Tool Calls"| WS_LIVE <--> LIVE
  UI <-->|"48kHz Stereo Pad"| WS_LYRIA <--> LYRIA
  UI <-->|"WAV Takes + Review + Approve"| API --> STORE
  API -->|"WAV + Browser Pitch Metrics"| REV
```

### Key Technical Highlights

- **One-Page Mobile-Friendly React + Tone.js Guide Track**: Real-time tempo (`40–160 BPM`), key transposition (`-6` to `+6` semitones), bar-accurate section looping (e.g., Bars 3–4 `"jingle all the way"`), and scrolling lyrics/chords with live playhead.
- **Browser Autocorrelation Pitch & Onset Check**: Zero-dependency pitch detector (`75–1000 Hz` vocal range) analyzes each bar's cents offset (`±30 cents` threshold) and vocal entry timing directly from the recorded PCM take.
- **Gemini 4 Live Voice Coach (`gemini-4-live`)**: Full-duplex native audio streaming (`16 kHz` PCM in / `24 kHz` PCM out), true **barge-in** (`interrupted` audio queue flush), `MINIMAL` thinking for snappy spoken coaching, and live tool calling (`set_part`, `set_tempo`, `set_key`, `loop_section`, `play`, `stop`, `record_take`, `review_take`, `submit_take`), backed by a Push-to-Talk / quick command fallback (`POST /api/rooms/:roomId/coach-command`).
- **Dual-Agreement `review_take` (`gemini-4-hydrogen`, `MEDIUM` thinking)**: Evaluates the uploaded WAV take alongside the song's reference notes and the browser's autocorrelation metrics, then merges both via `computeAgreedPitchStatus`. **A bar is flagged `flat` or `sharp` ONLY when both browser pitch detection and Gemini 4 agree on direction**—disagreements are suppressed to `on-pitch` to eliminate false-positive nitpicking.
- **Human-in-the-Loop `submit_take` Safety Gate**: Calling `submit_take(take_id)` **never** submits a take to the band mix automatically. It only opens an explicit **Approve Card** (`"Send your 'Alto - take 2' to the band mix?"`), and the backend enforces `userConfirmed === true` on `POST /api/rooms/:roomId/takes/:takeId/approve`.
- **Optional Lyria RealTime Christmas Pad (`models/lyria-realtime-exp`)**: Streams an optional cozy ambient Christmas chord bed (`48 kHz` stereo PCM, text weighted prompts only) underneath the guide track.
- **Cloud Run Ready**: Multi-stage Node 22 Express + `ws` server serving the built React SPA, `/api/*`, `/ws/live`, `/ws/lyria`, and `/midi/jingle-bells-1857.mid`, with fast local `/tmp` storage and optional Firestore + Cloud Storage persistence.

---

## Public Domain & Sample Disclosure

- **100% Public Domain Music**: `"Jingle Bells"` (composed by **James Lord Pierpont, 1857**) is in the **Public Domain** worldwide. The repo includes a zero-dependency MIDI generator (`scripts/generate-midi.mjs`) and the generated 4-track Standard MIDI File (`public/midi/jingle-bells-1857.mid`).
- **Zero Copyrighted Songs & Zero Voice Imitation**: No copyrighted recordings or artist voice imitations are used anywhere in the app or voice coach.
- **Clearly Labelled `SAMPLE` Mix Stems**: The pre-populated band mix stems (**Keys**, **Guitar**, and **Soprano**) in the default room (`xmas-party`) are **synthesized instrumental `SAMPLE` tracks** generated directly from the 1857 public-domain score and explicitly badged **`SAMPLE`** throughout the Room and Mix screens.

---

## Setup & Environment Variables

Copy `.env.example` to `.env` for local development. **Never commit `.env` or hardcode API keys.**

```bash
cp .env.example .env
```

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for Live/Review/Lyria) | — | Gemini API key (local `.env` only; inject via Cloud Run Secret Manager in production) |
| `PORT` | No | `8080` | HTTP & WebSocket server port |
| `GEMINI_LIVE_MODEL` | No | `gemini-4-live` | Model for `/ws/live` voice coach |
| `GEMINI_REVIEW_MODEL` | No | `gemini-4-hydrogen` | Model for `review_take` (`MEDIUM` thinking) |
| `LYRIA_MODEL` | No | `models/lyria-realtime-exp` | Optional Lyria RealTime ambient pad model |
| `GOOGLE_CLOUD_PROJECT` | No | — | Optional GCP project ID (enables Firestore room sync when paired with `GCS_BUCKET`) |
| `GCS_BUCKET` | No | — | Optional Cloud Storage bucket for take audio persistence |

---

## Run Locally

> Requires **Node.js 22+**.

```bash
# 1. Install dependencies
npm install

# 2. Configure local environment (add your GEMINI_API_KEY to .env)
cp .env.example .env

# 3. Start Vite frontend + Express/WS backend in dev mode
npm run dev

# 4. Run automated test suite (Vitest)
npm test

# 5. Build and run production server locally on http://localhost:8080
npm run build && npm start

# Optional: regenerate the public-domain 4-track MIDI file
npm run midi
```

---

## Deploy to Google Cloud Run

### 1. Store `GEMINI_API_KEY` in Google Cloud Secret Manager (Recommended)

```bash
# Create the secret (pipe from stdin so it stays out of shell history)
printf '%s' "$GEMINI_API_KEY" | gcloud secrets create GEMINI_API_KEY --data-file=-

# Grant Cloud Run's default compute service account access to the secret
PROJECT_NUMBER=$(gcloud projects describe "$(gcloud config get-value project)" --format='value(projectNumber)')
gcloud secrets add-iam-policy-binding GEMINI_API_KEY \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

### 2. Deploy with `./deploy.sh` or `gcloud run deploy`

```bash
# Using the included deploy helper (uses Secret Manager by default)
./deploy.sh

# Or directly with gcloud:
gcloud run deploy lets-jam \
  --source . \
  --region "${REGION:-us-central1}" \
  --allow-unauthenticated \
  --session-affinity \
  --set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest
```

### Fallback (Before Secret Manager Is Set Up)

If you want to test Cloud Run before provisioning Secret Manager, pass `GEMINI_API_KEY` from your local shell environment without printing it:

```bash
GEMINI_API_KEY=your_key_here ./deploy.sh --env-fallback
```

---

## End-to-End Demo Script (5 Steps)

1. **Join the Room (`?room=xmas-party`)**: Open the **Room** screen to see `"Jingle Bells (1857 · Public Domain)"`, the downloadable MIDI file, and the band members (`Keys [SAMPLE]`, `Guitar [SAMPLE]`, `Soprano [SAMPLE]`, `Drums`, and `You`).
2. **Voice-Directed Loop Setup**: Open **Rehearse**, tap the Coach Noel mic (or quick command chip), and say:
   > *"I'm alto, slow it to 60 and loop the 'jingle all the way' bit."*
   Coach Noel calls `set_part('alto')`, `set_tempo(60)`, `loop_section(3, 4)`, and `play()`, looping Bars 3–4 (`"jin-gle all the | way!"`) at 60 BPM.
3. **Record Take 1 & Dual-Agreement Review**: Record Bars 3–4 singing intentionally slightly flat on `"way!"`. After the take finishes, the browser pitch detector and Gemini 4 (`MEDIUM` thinking) both evaluate the take; because both agree Bar 4 is flat, the pitch strip highlights `"way!"` as **flat** and Coach Noel says something like *"You're a touch flat on 'way' — let's try it once more."*
4. **Retry Cleanly**: Say *"Again"* -> Coach triggers `record_take('alto')`. Sing Bars 3–4 cleanly on pitch -> the per-bar strip turns emerald (**on-pitch**).
5. **Human-in-the-Loop Approve & Layered Mix**: Say *"Send it to the band"* -> Coach calls `submit_take`, which **only** opens the **Approve Card** (`"Send your 'Alto - take 2' to the band mix?"`). Tap **Approve & Send to Band Mix**, then play the **Mix** screen to hear your approved Alto harmony layered in sync with the clearly labelled `SAMPLE` Keys, Guitar, and Soprano stems.
