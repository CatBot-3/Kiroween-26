---
inclusion: always
---
# Tech

## Stack

- TypeScript (strict) everywhere. pnpm workspaces.
- `packages/modem`: pure TS, no DOM, sample-rate agnostic. Runs in Node, AudioWorklet and browser.
- `packages/channel`: phone-channel simulator, seeded and deterministic.
- `apps/web`: Vite + React. Live audio through an AudioWorklet; playback through `AudioBufferSourceNode` from a rendered `Float32Array`; files through `decodeAudioData` on an `OfflineAudioContext`.
- `apps/bridge`: one streaming (SSE) endpoint that holds the LLM key. Provider is configurable (decision 16): mock, Anthropic, OpenAI, DeepSeek, Gemini or Amazon Bedrock, set in `apps/bridge/.env` or by `pnpm bridge:setup`. Adapters use plain `fetch`; no provider SDK except the optional Bedrock one.
- Tests: Vitest + fast-check (property-based).
- Hosting: any HTTPS static host; `getUserMedia` needs a secure context.

## Constraints and why

- Microphone capture must disable `echoCancellation`, `noiseSuppression` and `autoGainControl`. They are tuned for speech and can suppress steady tones.
- Transmit with continuous-phase FSK. Jumping phase at bit edges causes clicks and spectral splatter that real TTYs may misread.
- The modem never allocates per sample in the hot path. AudioWorklet quanta are 128 samples.
- New dependencies: MIT, Apache-2.0 or BSD only. No GPL code anywhere (Asterisk, spandsp and minimodem are GPL). Ask before adding any dependency to `packages/modem`.
- Secrets only in the bridge server environment: real env vars or the gitignored `apps/bridge/.env` on the server. Never in client code, steering, logs or committed files.

## Commands

`pnpm dev`, `pnpm test`, `pnpm eval:cer`, `pnpm fixtures` (minimodem; Linux, WSL or CI).

## Browsers

Desktop Chrome and Firefox are required; Safari and mobile are best-effort but the virtual TTY page should work on a phone.
