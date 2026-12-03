# GhostLine

> The line is dying. The people on it are not.

GhostLine turns any browser into a TTY (the text telephone used by Deaf, hard-of-hearing and DeafBlind people) and lets an AI take one side of the call. No hardware, no install, and the audio never leaves your browser.

Built for **Kiroween 2026**, Resurrection category.

<!-- Fill every TODO from docs/WORKLOG.md before submitting. Do not claim anything the log does not show. -->

## Judges' quick tour

1. **Watch the demo video** (under 3 minutes): YouTube TODO link. A local, offline-mock capture with burned-in captions is in the repo: [`docs/demo/GhostLine-demo.mp4`](docs/demo/GhostLine-demo.mp4), captions in [`docs/demo/GhostLine-English.srt`](docs/demo/GhostLine-English.srt). It uses the mock provider, not a real model.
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

Every claim below points to a file in `.kiro/` or a row in `docs/WORKLOG.md`.

| Kiro feature | How we used it | Why it mattered |
| --- | --- | --- |
| Specs | The Kiro IDE agent wrote all 7 specs (`.kiro/specs/*/requirements.md`, `design.md`, `tasks.md`) from the briefs in `docs/briefs/`, keeping each brief's IDs (MC-1, RD-1, ...) in EARS-style requirements, then implemented the tasks: 83 checked and 4 open (phone-to-laptop test, real-model evaluation, public deployment, real phone call). Requirements changed only through the dated **Amendments** sections, each with a row in `docs/DECISIONS.md`. Tasks were implemented in agent chat sessions, not through the spec task runner (WORKLOG rows 2-8, 15) | When a measurement disagreed with the plan, the spec said what changed and why. For example, the first CER sweep showed lost sync at 15 dB, and the fix is recorded as decision 8 (rows 2, 12) |
| Steering | 8 files in `.kiro/steering/`: 3 always on (`product`, `tech`, `structure`), 4 loaded by file pattern (`tty-protocol`, `testing`, `llm-bridge`, `accessibility`), 1 manual (`update-worklog`, used to build this table). Tuned thresholds and protocol rules were written back into `tty-protocol.md` when tests changed them (rows 2, 12), and provider and sweep rules into `tech.md`, `llm-bridge.md` and `testing.md` (rows 10, 13) | Protocol facts (tones, bit time, shift rules, no decoding during transmit) held across sessions and specs |
| Hooks | 3 command hooks in `.kiro/hooks/`, created with Kiro's hook tool, each logged by `tools/hooks/run.mjs` to `.kiro/hook-runs.log`. `guard-writes` (before file writes; blocks GPL headers and things that look like keys): 209 runs when this table was written on 2026-12-02, none blocked (the log has the current count). `modem-tests-on-save`: 2 automatic runs, both green. `cer-after-task`: 0 runs, because it triggers on the spec task runner, which was not used. 2 more log lines are labelled `manual-test-*` (run by hand to test the commands) (rows 2, 12, 15) | Two hard rules (no GPL code, no secrets in the repo) are checked mechanically on every write |
| Property-based testing | 6 `*.prop.test.ts` files with fast-check (fixed seed), written from the correctness properties in the specs' `design.md`: round trip at 8, 44.1 and 48 kHz; idempotent normalization; mode code at least every 72 characters; no characters from silence, noise or speech; framing errors never become characters; the AI reply is always TTY text of at most 140 characters ending in GA; garbled emergency phrases always trigger the 911 message. While they were written, the tests found 4 bugs: 3 by property tests, 1 by an example test (row 6) | The guardrails are tested against generated garbles, not just a fixed list |
| An independent oracle | Round-trip tests only prove our encoder and decoder agree with each other. minimodem fixtures (made by Claude, row 11) showed our decoder misread minimodem's audio: minimodem returns to letters after a space, and our decoder did not. Round trip could not catch this, because our own encoder always resends the shift code. The spec was amended (MC-11.7), the decoder fixed, and MC-2 now passes in both directions with 0 skips (rows 11, 12; decision 17) | This interoperability bug would have garbled every word after a number on calls from many TTYs |
| MCP | Not used. No MCP server is configured in this workspace (row 15) | |
| Kiro CLI | Non-interactive Kiro CLI sessions (WORKLOG rows 21-28) made the repair-eval and bridge changes after the release review: the eval now sends the model the same candidates the browser sends, per-turn timing in the browser and the bridge, a quote fix in the reply parser, and the opt-in hybrid repairer (`packages/medium/src/hybrid.ts`, off by default). Those sessions had no working Node, so Codex ran every test and measurement on Windows. Kiro CLI recorded the results without re-measuring them and did not run the spec task runner. | Results are labelled by who measured them. The hybrid scored 41/60, the same as the rules, so it stays off. The pure small model scored 9/60 (CER 12.2%, worse than the 4.1% before repair), so the public Medium demo uses the offline mock. See `lab/evidence/README.md` |
| Other AI tools | Claude (claude.ai chat) drafted the planning documents and feature briefs, then generated the independent minimodem fixtures and reviewed interoperability (rows 1 and 11). Codex reviewed the release, corrected the deployment spec and tested how the evaluation handles provider failures (rows 19–20). | The work log attributes implementation and independent verification to the tools that performed them. |

## Prior art

Decoding TTY tones is not new. See `docs/DEVELOPMENT.md` (Prior art) for the projects we learned from and how GhostLine differs.

## Not a relay service

GhostLine is a prototype. It is not a telecommunications relay service and must not be used to reach emergency services. TTY users can call 911 directly.

## License

MIT, see `LICENSE`.
