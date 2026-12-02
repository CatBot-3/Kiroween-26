# Brief 03: live-audio (live decode + transmit)

**Goal.** Answer a TTY call in a browser tab: hear tones through the microphone, show text as it arrives, type replies that play as tones.

## In scope

- Microphone capture with `echoCancellation`, `noiseSuppression` and `autoGainControl` set to false; input device picker; permission and error states.
- Decoder running in an AudioWorklet; character events posted to the UI.
- Signal indicator: silence / tone / voice, and a mark-space meter.
- Transmit box: Enter sends; preview shows exactly what will be sent after normalization, with dropped characters flagged; one-key `GA` and `SK`.
- Receive is muted while transmitting and for 200 ms after; the UI says so.
- Conversation view with turns split on `GA`.

## Out of scope

LLM features, phone-line connection, mobile Safari guarantees.

## Acceptance criteria (draft)

- LA-1 A character appears on screen within 300 ms of the end of its stop bit (measured with a fixture played through a loopback).
- LA-2 The capture constraints are verified at runtime and the UI warns if the browser ignored them.
- LA-3 Our own transmission is never decoded as input.
- LA-4 Works in desktop Chrome and Firefox; Safari best-effort with a visible notice.
- LA-5 Every audio state has a visual and screen-reader equivalent.

## Prompt for Kiro

> Create a Requirements-First feature spec named `live-audio` from the attached brief `docs/briefs/03-live-audio.md`. Use the `modem-core` API. Keep the brief's IDs (LA-1 ... LA-5). The design must explain the AudioWorklet message protocol and how receive muting is implemented.
