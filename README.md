# Let's Jam

A jam room in the browser, built for a Gemini hackathon. Sing "Jingle Bells", add drums, and call a friend who plays the keys.

## The demo

1. Open the studio. There is one track, **Voice**. Wear headphones.
2. Press **record** and sing to the metronome. Your waveform draws live and the key is heard after two bars.
3. Press **Add drums**: they join on the next bar.
4. Press **Invite friend**. Sam joins the call and a new project starts.
5. Press **record**: drums play bar 1, Sam's keys come in on bar 2, and you sing from bar 3.
6. Press **stop**, then **play**, and mix the tracks with mute, solo and volume.

No microphone? Open the app with `?demo` on the end of the address to record a built-in stand-in singer.

## What is real and what is simulated

- **Real:** mic recording, key detection, the metronome, drums, keys and synced playback (Web Audio and Tone.js).
- **Simulated:** the friend, the video call, the chat replies and pitch fix. The "Gemini Live" tags in the chat show where voice tool calls will appear.
- **Not connected yet:** the studio screen does not call Gemini. The Gemini server code is in this repo and wiring it into the studio is the next step.
- The song is public domain (James Lord Pierpont, 1857). All instrument sounds are generated in code.

## Run it

Needs Node.js 22 or newer.

```bash
npm install
cp .env.example .env   # add your GEMINI_API_KEY; never commit this file
npm run dev            # studio on http://localhost:5173, server on :8080
npm test
npm run build && npm start
```

## Code map

| Folder | What is in it |
| --- | --- |
| `src/studio` | The studio screen and its sound engine (`engine.ts`, `store.tsx`) |
| `src/ui` | Theme and small shared components |
| `src/server` | Express and WebSocket server: Gemini Live bridge, take review, Lyria proxy |
| `src/client` | Browser audio helpers and the hooks that talk to the server (`useLiveCoach`, `useRoom`) |
| `src/shared` | Song data and types |

## Connecting Gemini

- `src/client/hooks/useLiveCoach.ts` talks to `/ws/live`, served by `src/server/liveCoach.ts`.
- The studio's actions (record, add drums, invite friend, mute, stop) are in `src/studio/store.tsx`; expose these as Gemini tools.
- The server's current tools were written for an earlier rehearsal-room screen, so their names need to be matched to the studio actions.
- The API key stays on the server.

## Environment variables

| Variable | Needed | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | for Gemini features | Gemini API key |
| `PORT` | no | server port, default 8080 |
| `GEMINI_LIVE_MODEL`, `GEMINI_REVIEW_MODEL`, `LYRIA_MODEL` | no | model overrides; check the current model ids in the Gemini docs |
| `GOOGLE_CLOUD_PROJECT`, `GCS_BUCKET` | no | optional cloud storage |

## Deploy to Cloud Run

Put the key in Secret Manager as `GEMINI_API_KEY`, then run `./deploy.sh`.

## Next steps

Gemini voice bandleader in the studio, real friends over the network, real video calls, more instruments, saving projects, more songs.

## Licence

MIT. See `LICENSE`.
