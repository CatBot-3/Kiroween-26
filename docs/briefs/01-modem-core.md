# Brief 01: modem-core

**Goal.** A pure TypeScript library that encodes text into US TTY (Baudot, 45.45 baud) audio and decodes TTY audio back into text, at any sample rate, in batch and streaming modes.

**Why.** Every other feature sits on it. Its correctness and robustness numbers are our strongest Technological Implementation evidence.

## In scope

- Character tables (US_TTY letters and figures) generated from baudot.js and verified against minimodem.
- `normalizeForTty(text)`: uppercase, transliterate or drop unsupported characters, report what was dropped.
- Encoder: shift insertion, mode code before any shift and at least every 72 characters, configurable stop bits, continuous-phase FSK, 5 ms fade only at transmission start and end, output level -6 dBFS.
- Streaming decoder: band-pass, two quadrature tone detectors (1400/1800 Hz), silence / tone / voice classifier, UART framer resynchronizing on each start bit, Baudot shift state.
- Character events carry: char, raw 5-bit code, shift state, start and end time, confidence. Also a framing-error event and a signal-state stream for the UI.
- Golden fixtures made with minimodem and committed.

## Out of scope

50-baud international TTY, other V.18 modes, any UI, any network code.

## Acceptance criteria (draft; Kiro converts to EARS)

- MC-1 Clean round trip has 0 errors for every character in both shift sets at 8, 44.1 and 48 kHz.
- MC-2 Decoding every minimodem fixture gives 0 errors; minimodem decodes our encoder output with 0 errors.
- MC-3 CER at most 1% at 15 dB SNR through the channel simulator (target, confirm on day 2).
- MC-4 No character events from 60 s of silence, white noise, or a speech-like signal (at most 1 false alarm per minute).
- MC-5 The encoder never emits more than 72 characters without a mode code.
- MC-6 Generated bit durations are within 0.1 ms of 22.0 ms and the phase is continuous at bit edges.
- MC-7 In streaming mode a character event is emitted within 50 ms of the end of its stop bit.
- MC-8 The package has no DOM dependency and runs under Node and in an AudioWorklet.

## Correctness properties to include

Round trip; normalize is idempotent; no events from silence; mode-code spacing never exceeds 72; framer never emits a character whose stop bit is space.

## API sketch (Kiro may refine in design.md)

```ts
export function normalizeForTty(text: string): { text: string; dropped: string[] };
export function encodeText(text: string, opts: { sampleRate: number; stopBits?: 1 | 1.5 | 2 }): Float32Array;
export class TtyDecoder {
  constructor(opts: { sampleRate: number });
  push(samples: Float32Array): TtyEvent[];
  flush(): TtyEvent[];
}
export type TtyEvent =
  | { kind: 'char'; char: string; code: number; shift: 'LTRS' | 'FIGS'; t0: number; t1: number; confidence: number }
  | { kind: 'framing-error'; t0: number }
  | { kind: 'signal'; state: 'silence' | 'tone' | 'voice'; mark: number; space: number; t: number };
```

## References

`docs/DEVELOPMENT.md` sections "TTY protocol reference" and "Core DSP design"; steering `tty-protocol.md` and `testing.md`.

## Prompt for Kiro

> Create a Requirements-First feature spec named `modem-core` from the attached brief `docs/briefs/01-modem-core.md`. Write each acceptance criterion in EARS form and keep the brief's IDs (MC-1 ... MC-8) so requirements trace back to it. In the design, include the correctness properties listed in the brief as property-based tests with fast-check. Keep the out-of-scope list out. Task 1 should scaffold the pnpm workspace, the `packages/modem` package and the test runner.
