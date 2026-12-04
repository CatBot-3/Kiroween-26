# Design: voice-mode

## Overview

All new code lives in `apps/web/src/voice/` and runs in the browser. The line engine (`useTtyLine`) is unchanged. `/live` composes three pieces:

```text
TTY tones -> mic -> RxCore -> onChar -> PhraseChunker --(1 s quiet)--> ttyToSpeech -> speechSynthesis (local voice)
user voice -> SpeechRecognition (on-device or consented) -> parseSpoken -> draft --("go ahead")--> line.send(text + " GA")
```

## Pure modules (unit and property tested)

- `speech.ts`
  - `ttyToSpeech(text): string`: lowercases, expands the VM-1.2 abbreviations as whole words, maps runs of two or more X to "correction", collapses whitespace.
  - `PhraseChunker`: `push(ch, t)`, `due(t): string | null` (returns and clears the pending text when `t - lastCharTime >= quietSeconds` and the pending text is not blank), `clear()`. Times are seconds from any monotonic clock.
- `spoken.ts`
  - `parseSpoken(transcript): { text: string; end: 'GA' | 'SK' | null }`: replaces spoken punctuation (VM-2.3), strips a trailing "go ahead" / "stop keying" / "end the call" with surrounding punctuation, trims.
  - `pauseReason({ sending, receivingTones, reading }): VoicePause | null`, in that priority order (VM-3.1).

## Hooks

- `useSpeechOut()`: picks the first `speechSynthesis` voice with `localService` and an `en` language (`en-US` first), re-checking on `voiceschanged`. Exposes `available`, `voiceName`, `speaking`, `phrase`, `speak(text)`, `cancel()`.
- `useSpeechIn({ onFinal, paused })`: wraps `SpeechRecognition` or `webkitSpeechRecognition`.
  - Engine check on mount: if `SpeechRecognition.available` exists, query `{ langs: ['en-US'], processLocally: true }`; `available` gives `local`, `downloadable`/`downloading` gives `downloadable`, otherwise `cloud`. No `available` but a constructor gives `cloud`. No constructor gives `unsupported`.
  - `local` sets `processLocally = true`. `cloud` needs `allowCloud()` first (VM-4.2).
  - `continuous = true`, `interimResults = true`, `lang = 'en-US'`. Chrome ends sessions after silence; `onend` restarts while Talk is on and not paused.
  - `paused` true calls `abort()` at once; `paused` false starts again after 400 ms (VM-3.2).
  - Errors: `not-allowed` turns Talk off with a message; `no-speech` and `aborted` are ignored; others are shown.

## Page wiring (`LivePage`)

- `useTtyLine({ onChar })` pushes printable characters into the chunker with `performance.now() / 1000`.
- A 200 ms interval calls `chunker.due(now)` unless a burst is being sent (VM-1.4); a due phrase is spoken when read-aloud is on.
- `send(text)` cancels speech first (VM-1.5), then calls `api.send`.
- `paused = pauseReason({ sending: rxState is 'sending' or 'muted', receivingTones: rxState is 'tone', reading: speaking or (read-aloud on and the chunker has pending text) })`. Without the pending-text part, recognition would start in the gap between the caller's last tone and the start of read-aloud (found by the `live-voice` browser check).
- The reply draft moves from `TransmitBox` state to the page (`TransmitBox` gets optional `draft` and `onDraftChange` props; without them it keeps its own state, so `/tty` and `/medium` are unchanged).
- Practice call: `useSimulatedCall(api)` is extracted from `TtyPage` (same behaviour) and used by both pages; `/live` always runs it in manual mode.

## Why these choices

- Reading on a 1 s pause, not per character: speech from the laptop speaker would otherwise overlap the caller's tones at the laptop microphone. TTY callers pause between thoughts and before GA, so a 1 s gap gives phrase-sized speech.
- Pausing recognition during tones: TTY tones and our own read-aloud speech would otherwise be transcribed and sent back.
- Local voices only: a network voice would send the caller's text to a third party.
- Draft review by default with "go ahead" to send: matches TTY turn-taking, lets the user fix recognition errors, and sends whole turns, which matters at about 6 characters per second.

## Testing

- `speech.test.ts`, `spoken.test.ts`: examples for every abbreviation and command; fast-check properties: `ttyToSpeech` never contains a whole-word `GA`/`SK`; `parseSpoken(x).text` never ends with "go ahead"; `normalizeForTty(parseSpoken(x).text)` drops nothing for ASCII letters, digits and spaces.
- `PhraseChunker`: emits once after the quiet gap, never while characters keep arriving faster than the gap.
- `LivePage.test.tsx` (jsdom, fake `SpeechRecognition` and `speechSynthesis`): final result fills the draft; "go ahead" sends with GA; cloud engine needs consent; no recognition engine shows the fallback message.
- Manual: practice call in Chrome on macOS; a real TTY call is the owner's task.
