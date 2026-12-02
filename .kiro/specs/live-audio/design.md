# Design: live-audio

## Overview

```text
apps/web/src/audio/
  rxCore.ts          pure TS: TtyDecoder + mute window + clock mapping (testable in Node)
  rx.worklet.ts      AudioWorkletProcessor wrapping RxCore
  line.ts            TtyLine: AudioContext, mic capture, sim input, rx node, TxQueue, listeners
  txQueue.ts         schedules encoded bursts back to back on the AudioContext clock
  capture.ts         getUserMedia with processing off, settings check, error mapping
  support.ts         secure context / getUserMedia / AudioWorklet / Safari detection
  turns.ts           pure: turn segmentation on GA / SK / GA OR SK
  useTtyLine.ts      React hook: line state, conversation, signal, latency
  components/        SignalIndicator, LevelMeters, ConversationView, TransmitBox, DevicePicker, MicPanel, LiveAnnouncer
apps/web/src/live/LivePage.tsx
```

## Audio graph

```text
mic MediaStreamSource ─┐
sim AudioBufferSource ─┴─> inputGain ─> rxNode (AudioWorklet, 1 in / 1 out, outputs silence) ─> gain 0 ─> destination
sim AudioBufferSource ───────────────────────────────────────────────────────────────────────> destination (so it is heard)
TxQueue AudioBufferSource ───────────────────────────────────────────────────────────────────> destination
```

The rx node is connected to the destination through a zero gain so every browser keeps pulling it.

## AudioWorklet message protocol

Main -> worklet (`port.postMessage`):

| Message | Meaning |
| --- | --- |
| `{ type: 'mute', from, until }` | Discard decoded characters while `from <= currentTime < until` (AudioContext seconds). Multiple windows are merged. |
| `{ type: 'reset' }` | New call: decoder back to its initial state (LTRS, idle). |

Worklet -> main:

| Message | Meaning |
| --- | --- |
| `{ type: 'ready', sampleRate }` | Processor constructed. |
| `{ type: 'events', events, ctxTime }` | Decoder events from one or more 128-sample quanta; `t0`/`t1` are converted to AudioContext seconds. Sent when a char/shift/error event exists, or every 20 ms for signal events. |
| `{ type: 'signal', state, mark, space, muted, ctxTime }` | Latest classifier output, every 20 ms. |

Events are batched per quantum; nothing is allocated per sample (RxCore reuses one input buffer).

## Receive muting (LA-3)

`TxQueue.send()` knows the AudioContext time at which a burst starts and ends. `TtyLine` posts `{ mute, from: start, until: end + outputLatency + 0.2 }`, where `outputLatency` is `AudioContext.outputLatency` (or `baseLatency`, or 0.05 s if neither is reported). Inside the worklet, `RxCore.process()` replaces input samples with zeros while muted, so the decoder sees silence: a frame in progress ends as a framing error, which is dropped with the rest of the muted events, and the shift state is kept (LA-3.2). The signal message carries `muted: true` so the UI shows "receive muted". Muting in the worklet (not on the main thread) means a late message cannot leak characters decoded from our own tones: the mute message is posted before the burst is scheduled to start.

## Clock mapping and latency (LA-1)

The worklet knows `currentTime` at the start of each quantum and how many samples it has pushed, so it converts stream time to AudioContext time: `ctx = streamStartCtxTime + streamTime`. On receipt the hook records `latency = ctx.currentTime - e.t1ctx` after the React commit (measured in a `useEffect` after the character renders) and keeps the median. The decoder emits within about 0 ms of the stop bit end (modem-core MC-7) and a quantum is 2.7 ms at 48 kHz, so the budget is dominated by message and render time. The number excludes microphone hardware latency, which the page cannot see; the UI says so.

## Capture (LA-2, LA-6)

`getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } })`. After it resolves, `track.getSettings()` is checked: a value of `true` produces "The browser turned on <setting>. TTY tones may be suppressed. Try Chrome or Firefox, or another input device."; `undefined` produces "The browser did not report <setting>; it may be on." Errors map by `DOMException.name`: `NotAllowedError`, `NotFoundError`, `NotReadableError`, `OverconstrainedError`, `SecurityError`, with a next step each. Device labels come from `enumerateDevices()` after permission; the picker re-lists on `devicechange`.

## Transmit (LA-7)

`TxQueue` holds one `TtyEncoder` at the context rate. `send(text)` encodes, wraps the samples in an `AudioBuffer`, schedules it at `max(currentTime + 0.05, queueEnd)`, and returns `{ start, end, text }`. The line notifies listeners when a burst starts and ends (timers on the context clock via `source.onended` plus a start timeout). The encoder state is reset when the queue has been idle for more than 1 s, so each new transmission begins with a mode code (MC-5.1).

The transmit box previews `normalizeForTty(draft)`; dropped characters are listed ("Will not be sent: @ %") and the preview is what is sent. Enter sends; Shift+Enter is a newline; `GA` and `SK` buttons append and send in one press.

## Turns (LA-8)

`TurnTracker` (pure): `addIncoming(ch, t)`, `addOutgoing(text, t)`, `turns()`. Incoming characters append to an open "Caller" turn. A turn closes when its text, trimmed, ends with the token `GA`, `SK` or `GA OR SK` preceded by a space or the start of the turn, and either a newline follows or nothing arrives for 1 s (`tick(t)`), so `GAS` does not close a turn. Outgoing sends create "You" turns and close any open incoming turn.

## UI

- `MicPanel`: Start/Stop listening, `DevicePicker`, permission/constraint warnings, the Safari notice.
- `SignalIndicator`: dot + words: "Listening (quiet)", "TTY tones", "Voice or noise", "Sending", "Receive muted". `aria-live` region updated on state change at most every 2 s.
- `LevelMeters`: two `<meter>`-like bars labelled "Mark 1400 Hz" and "Space 1800 Hz", with dBFS text.
- `ConversationView`: `<ol aria-label="Conversation">`; open turn shows a blinking cursor (no blink with reduced motion).
- `LiveAnnouncer`: visually hidden `aria-live="polite"` region; incoming text flushed on space, newline, or 1.5 s idle.

## Testing

- `rxCore.test.ts`: our burst during a mute window yields no characters (LA-3.1); remote text after the window decodes; shift state survives the mute (LA-3.2); clock mapping.
- `turns.test.ts`: GA/SK/GA OR SK splitting, `GAS` not closing, outgoing turns.
- `txQueue` timing math as a pure helper test (`nextStart`).
- `capture.test.ts`: settings check messages and error mapping.
- `LivePage.test.tsx`: unsupported-browser message in jsdom (no AudioWorklet), preview with dropped characters, GA button.
- Browser: `tools/e2e/checks.mjs` runs `/live` in headless Chrome with a fake microphone fed from a fixture WAV and checks the text appears, the measured median latency is under 300 ms, and sending a reply shows "Receive muted" (LA-1, LA-3, LA-5). Firefox is not automated here; LA-4.1 for Firefox is a manual check.
