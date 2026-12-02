# GhostLine

> The line is dying. The people on it are not.

GhostLine turns any browser into a TTY (the text telephone used by Deaf, hard-of-hearing and DeafBlind people) and lets an AI take one side of the call. No hardware, no install, and the audio never leaves your browser.

Built for **Kiroween 2026**, Resurrection category.

<!-- Fill every TODO from docs/WORKLOG.md before submitting. Do not claim anything the log does not show. -->

## Judges' quick tour

1. **Watch the demo video** (under 3 minutes): TODO link
2. **Open the live app**: TODO link. Press "Simulate incoming call" to hear and decode a TTY call without any hardware.
3. **Read "How we used Kiro"** below. It maps to the Technological Implementation criterion.
4. **Look in `.kiro/`**: steering in `.kiro/steering/`, one spec per feature in `.kiro/specs/`, hooks in `.kiro/hooks/`.

## What it does

- **Decode a recording** (`/decode`): open a WAV, MP3, M4A or WebM of a TTY call or voicemail and read it as a timestamped transcript. Uncertain characters are marked, and a raw view shows shift codes and framing errors. The file is decoded on your device and never uploaded.
- **Answer a live call** (`/live`): put a phone on speaker next to the computer. Text appears as the caller types; your typed reply plays as TTY tones. The receiver is muted while you send, so your own tones are never decoded.
- **Virtual TTY** (`/tty`): a TTY on any screen, phone included. Every key is sent as tones at once. **Simulate incoming call** plays a scripted three-turn call with no microphone.
- **AI on the line** (`/medium`): an AI takes one side of the call. It repairs garbled Baudot (a lost shift code turns letters into figures; GhostLine undoes that exactly) and keeps its replies to what a TTY can carry: uppercase, at most 140 characters, ending in GA. Emergency and self-harm guardrails run before any text leaves the browser.
- **Lab** (`/lab`): the character error rate against noise for five phone-channel conditions, from the committed eval output. It also has a channel simulator you can hear and a live spectrogram.

## Run it locally

Needs Node 24+ and pnpm 9.

```text
pnpm install
pnpm dev            # web app on http://localhost:5173
pnpm bridge:setup   # choose the AI provider (Anthropic, OpenAI, DeepSeek, Gemini, Bedrock), key and model -> apps/bridge/.env
pnpm bridge         # Medium-mode server on :8787 (offline mock provider until you run setup)
pnpm test           # unit and property tests
pnpm eval:cer       # CER vs SNR sweep -> lab/cer.json (fails on a regression at 15 dB)
pnpm eval:repair    # repair eval -> lab/repair.json
pnpm build && pnpm --filter @ghostline/web preview   # then: node tools/e2e/smoke.mjs (headless Chrome checks)
pnpm --filter @ghostline/web dev:https              # HTTPS on the LAN, so a phone can use its microphone on /tty
```

Server settings (AI provider, kill switches, phone bridge) are in `apps/bridge/.env.example` and `apps/bridge/README.md`. Deployment steps: `docs/DEPLOY.md`.

## How we used Kiro

| Kiro feature | How we used it | Why it mattered |
| --- | --- | --- |
| Specs | TODO | TODO |
| Steering | TODO | TODO |
| Hooks | TODO | TODO |
| Property-based testing | TODO | TODO |
| MCP | TODO | TODO |
| Other tools | TODO: name every other AI tool used and what it did | Honest provenance |

## Prior art

Decoding TTY tones is not new. See `docs/DEVELOPMENT.md` (Prior art) for the projects we learned from and how GhostLine differs.

## Not a relay service

GhostLine is a prototype. It is not a telecommunications relay service and must not be used to reach emergency services. TTY users can call 911 directly.

## License

MIT, see `LICENSE`.
