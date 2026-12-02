# Design: phone-bridge

## Overview

```text
packages/medium/src/rxCore.ts      RxCore moved here from apps/web (web re-exports it): decoder + mute windows
apps/bridge/src/phone/
  twilio.ts     signature validation, stream token, TwiML
  call.ts       PhoneCall: one call's state machine, independent of the socket (testable)
  ws.ts         upgrade handling for /twilio/media with the `ws` package (MIT)
```

Routes added to the existing bridge server:

| Route | Behaviour |
| --- | --- |
| `POST /twilio/voice` | Twilio voice webhook. Validates `X-Twilio-Signature`, then returns TwiML: `<Connect><Stream url="wss://PUBLIC_HOST/twilio/media"><Parameter name="token" value="HMAC(callSid)"/></Stream></Connect><Hangup/>` |
| `GET /twilio/media` (WebSocket upgrade) | Bidirectional media stream for one call |

Both answer 503 unless `PHONE_ENABLED=true` and `MEDIUM_ENABLED=true`.

## Twilio protocol (from the Media Streams docs, checked 2026-12-02)

Inbound: `connected`, `start` (`streamSid`, `callSid`, `customParameters`, `mediaFormat` audio/x-mulaw 8000 Hz mono), `media` (`payload` base64 mu-law, `timestamp` ms), `mark` (name echoed when our audio before it has played), `stop`. Outbound: `media` (`streamSid`, `payload`), `mark` (`name`), `clear`.

## Security

- **Webhook signature**: HMAC-SHA1 with `TWILIO_AUTH_TOKEN` over the full URL (`https://PUBLIC_HOST/twilio/voice`) followed by the POST parameters sorted by name, each as name+value, base64; compared in constant time.
- **Stream token**: the TwiML passes `token = HMAC-SHA256(PHONE_STREAM_SECRET or TWILIO_AUTH_TOKEN, callSid)` as a custom parameter; the WebSocket closes with code 1008 if the `start` message's token does not match its `callSid`. This ties a media stream to a call Twilio actually placed through our webhook.
- At most `PHONE_MAX_CALLS` (default 2) concurrent streams; extra ones are closed.
- Logs: call start/stop, duration, number of turns. No text, no phone numbers.

## PhoneCall (per call)

Clock: received samples (8000 per second) since `start`; every inbound frame advances it.

- **Receive**: each `media` payload is mu-law decoded and pushed through `RxCore` (8 kHz, block 160). Characters go to a `TurnTracker({ silenceSeconds: 4, settleSeconds: 0.5 })` and to a char buffer (code, shift, confidence), exactly like the browser's Medium pipeline.
- **Transmit**: `say(text)` encodes with a persistent `TtyEncoder` at 8 kHz (reset after 1 s idle), mu-law encodes, sends 160-byte frames, then a `mark` named `tx-N`. The estimated play window `[max(now, txEnd), txEnd + duration]` is muted at once; when Twilio echoes `tx-N`, the mute is extended to `markTime + 0.2 s` (PB-3.1). Replies are said chunk by chunk as the `ReplyShaper` releases words (PB-3.2).
- **Start**: say `DISCLOSURE` (PB-2).
- **Turn closed**: if a turn is already being answered, queue it. Otherwise run `runMediumTurn()` (the same function the HTTP endpoint uses) with `{ mode: PHONE_MODE (assistant | attendant), task: 'reply', history, turn: buildRepairInput(chars), orgProfile: PHONE_ORG_PROFILE }`. The bridge-side guardrails run first (no model call for emergency or self-harm). `token` events are shaped again and said; `guardrail` is said; on an emergency the call is marked ended and the socket is closed after the emergency message's mark returns, so Twilio continues to `<Hangup/>`.
- **Stop / close**: abort any running turn.

## Testing

- `twilio.test.ts`: signature accepts a correctly signed request and rejects a tampered parameter, URL or token; stream token round trip; TwiML contains the stream URL and token.
- `call.test.ts` (simulation, PB-1.2 and PB-2): a fake Twilio side drives `PhoneCall` with real mu-law frames of TTY audio through the phone-channel simulator at 20 dB. It decodes everything `PhoneCall` sends back. Checks: the first transmission decodes to the disclosure; 3 caller turns are decoded with CER <= 5%; each reply ends with GA; the receiver never decodes our own tones even when they are echoed back on the inbound track; an emergency turn gets the emergency message and the call ends after its mark.
- `ws.test.ts`: real HTTP + WebSocket server: unsigned webhook rejected; stream with a bad token closed with 1008; with a good token, outbound media arrives.
- PB-1.1 itself needs a Twilio number and a TTY; it is a manual test for the owner.
