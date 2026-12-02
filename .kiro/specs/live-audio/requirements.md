# Requirements: live-audio

Source brief: `docs/briefs/03-live-audio.md`. IDs LA-1 to LA-5 come from the brief; LA-6 onward cover in-scope items without an ID. Uses the `modem-core` API.

## Introduction

The `/live` route answers a TTY call in a browser tab: the phone is on speaker next to the computer, the microphone picks up the tones, text appears as it arrives, and typed replies play as tones. The audio engine built here (receive worklet, transmit queue, signal state) is reused by `/tty` and `/medium`.

Out of scope: LLM features, phone-line connection, mobile Safari guarantees.

## Glossary

- **Line engine**: the browser audio graph that captures input, runs the decoder in an AudioWorklet and plays transmissions.
- **Receive mute**: the period during our own transmission plus a 200 ms tail in which decoded input is discarded.
- **Turn**: text from one side, ended by `GA`, `SK` or `GA OR SK`.

## Requirements

### Requirement LA-1: Latency

1. WHEN a TTY character arrives at the decoder input, THE page SHALL display it within 300 ms of the end of its stop bit.
2. THE page SHALL measure this latency (from the worklet's stream clock to the moment the main thread renders) and show the median for the call.

### Requirement LA-2: Capture constraints

1. THE line engine SHALL request the microphone with `echoCancellation`, `noiseSuppression` and `autoGainControl` set to false and one channel.
2. WHEN capture starts, THE page SHALL read back `MediaStreamTrack.getSettings()` and, IF any of the three is on or cannot be read, THEN show a warning naming the setting and what to do.

### Requirement LA-3: No self-decoding

1. WHILE we transmit and for 200 ms after the transmission ends (plus the reported output latency), THE receiver SHALL discard decoded characters.
2. THE receive path SHALL keep its shift state across a mute.

### Requirement LA-4: Browsers

1. THE page SHALL work in desktop Chrome and Firefox.
2. WHEN the browser is Safari, THE page SHALL show a visible notice that Safari support is best-effort.
3. IF the page is not in a secure context or the browser lacks `getUserMedia` or AudioWorklet, THEN THE page SHALL say which is missing and what to do.

### Requirement LA-5: Visual and screen-reader equivalents

1. THE page SHALL show the receive state as words and an icon: listening (silence), TTY tones, voice or noise, sending, receive muted.
2. Received text SHALL be announced through a polite live region, in words or lines rather than single letters.
3. Signal state changes SHALL be available to screen readers without announcing more than once every 2 s.
4. THE mark and space levels SHALL be shown as labelled meters.

### Requirement LA-6: Microphone controls

1. THE page SHALL have Start and Stop listening controls and an input device picker.
2. IF permission is denied, no device is found or the device is busy, THEN THE page SHALL say what happened and what to do next.

### Requirement LA-7: Transmit

1. WHEN the user presses Enter in the message box, THE page SHALL send the text as tones; Shift+Enter SHALL insert a line break.
2. THE page SHALL preview exactly what will be sent after `normalizeForTty`, flagging dropped characters.
3. THE page SHALL offer one-press `GA` and `SK` buttons that append ` GA` / ` SK` to the message (or send them alone) and send.
4. Transmissions SHALL queue and play back to back without overlapping.

### Requirement LA-8: Conversation view

1. THE page SHALL show the conversation as turns, labelled "Caller" and "You", split on `GA`, `SK` or `GA OR SK`.
2. THE open incoming turn SHALL update as characters arrive.

## Amendments

None yet.
