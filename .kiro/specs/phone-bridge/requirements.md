# Requirements: phone-bridge (stretch, Could)

Source brief: `docs/briefs/07-phone-bridge.md`. IDs PB-1 and PB-2 come from the brief; PB-3 onward cover the notes in the brief. Reuses the `llm-bridge` server code (`apps/bridge`, `packages/medium`).

## Introduction

A real TTY dials a phone number; the server decodes the call audio, answers through the Medium pipeline and plays the reply as tones on the call. Telephony provider: Twilio Programmable Voice with bidirectional Media Streams (`<Connect><Stream>`), which deliver 8 kHz G.711 mu-law, a codec that carries TTY well (decision 15, pending owner). It is shown in the demo video only; judges cannot easily call in.

## Requirements

### Requirement PB-1: Real call

1. WHEN a TTY (or the virtual TTY over a real phone) makes a 3-turn call to the number, THE caller's decoded text SHALL have at most 5% CER.
2. THE repository SHALL include a simulated call test (Twilio message protocol, mu-law audio, phone-channel noise) as a proxy for PB-1.1, labelled as a simulation.

### Requirement PB-2: Same safety rules

1. THE phone bridge SHALL apply every `llm-bridge` safety rule: disclosure as the first transmission, emergency message and end of call on emergency intent, crisis resources on self-harm intent, the reply post-processor, and the kill switch.

### Requirement PB-3: Line behaviour

1. THE receiver SHALL be muted while our tones play and for 200 ms after Twilio reports that playback ended.
2. Replies SHALL be sent as they stream, as 20 ms mu-law frames, with a mark after each burst.

### Requirement PB-4: Security and limits

1. THE voice webhook SHALL reject requests without a valid `X-Twilio-Signature` (unless `PHONE_ALLOW_UNSIGNED=1` for local development).
2. THE media WebSocket SHALL reject a stream whose `start` message lacks a valid per-call token.
3. THE number of concurrent calls SHALL be capped, and `PHONE_ENABLED` SHALL be a separate kill switch (both it and `MEDIUM_ENABLED` must be true).
4. Credentials SHALL come only from the server environment, and no call content SHALL be logged.

## Amendments

- 2026-12-02, PB-3.1: the first simulation failed PB-1.2 (CER 7.5%): the receive mute, based on an estimate of when Twilio finishes playing, still covered the start of the caller's next turn. The mute now ends 200 ms after the last mark returns (`RxCore.endMuteAt`); the estimate is only a fallback until the mark arrives. Simulation then passed.
- 2026-12-05, decision 31: the line is live. The Twilio number (510) 288-0375 reaches the bridge on Render in Auto-attendant mode (the fictional clinic's front desk, mock provider), and the home page shows the number, so anyone with a TTY can call it; the Introduction's "judges cannot easily call in" no longer holds. Decision 15 (Twilio Media Streams) is now in use with a real account. No requirement changes. PB-1.1 stays open until a 3-turn call's CER is recorded (task 6.2).
