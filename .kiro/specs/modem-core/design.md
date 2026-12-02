# Design: modem-core

Implements `requirements.md` in this folder. Protocol facts come from steering `tty-protocol.md`; DSP rationale from `docs/DEVELOPMENT.md` section 8.

## Overview

```text
packages/modem/src/
  tables.generated.ts   US_TTY letters/figures, generated from baudot.js (MC-9)
  tables.ts             lookups: char -> {code, page}, code+page -> char
  normalize.ts          normalizeForTty (MC-10)
  encoder.ts            encodeText, TtyEncoder (MC-5, MC-6)
  biquad.ts             RBJ biquad filters, preallocated state
  decoder.ts            TtyDecoder: band-pass, correlators, classifier, framer, Baudot layer (MC-4, MC-7, MC-11)
  text.ts               eventsToText: char events -> display text
  wav.ts                16-bit PCM / float WAV encode and decode on Uint8Array (no Node APIs)
  cer.ts                edit-distance CER
  index.ts              public API
packages/channel/src/   seeded phone-channel stages (MC-3)
tools/tables/gen.mjs    regenerates tables.generated.ts from baudot.js
tools/fixtures/         make.sh (minimodem, Linux/WSL/CI) and make-ghostline.ts (our encoder)
tools/eval/cer.ts       CER vs SNR sweep -> lab/cer.json, regression check vs lab/cer-baseline.json
```

Workspace: pnpm workspaces, TypeScript strict, ES modules. Packages export their `src/index.ts` directly; relative imports use `.ts` extensions so tools run under Node 24 type stripping (`node tools/eval/cer.ts`) with no build step and no extra runner dependency. One Vitest config at the root runs every `*.test.ts`.

## Public API

```ts
export const US_TTY_LETTERS: readonly string[]; // 32 entries, index = code
export const US_TTY_FIGURES: readonly string[];
export const LTRS = 31, FIGS = 27;
export const TTY_CHARSET: ReadonlySet<string>;   // printable set + '\n'

export function normalizeForTty(text: string): { text: string; dropped: string[] };

export interface EncodeOptions {
  sampleRate: number;
  stopBits?: 1 | 1.5 | 2;     // default DEFAULT_STOP_BITS (2, decision 8)
  amplitude?: number;         // default 0.5 (-6 dBFS)
  markHz?: number;            // default 1400; channel sim uses it for frequency offset
  spaceHz?: number;           // default 1800
  bitMs?: number;             // default 22; channel sim uses it for timing offset
  fadeMs?: number;            // default 5; lead-in and tail of mark with raised-cosine fade
  unshiftOnSpace?: boolean;   // default true; see "Shift handling"
}
export function textToCodes(text: string, opts?): number[];    // normalized text -> codes incl. mode codes
export function encodeCodes(codes: number[], opts: EncodeOptions): Float32Array;
export function encodeText(text: string, opts: EncodeOptions): Float32Array;
export class TtyEncoder { constructor(opts); encode(text): Float32Array; reset(): void; } // streaming, keeps shift state

export class TtyDecoder {
  constructor(opts: DecoderOptions);   // sampleRate required, thresholds optional
  push(samples: Float32Array): TtyEvent[];
  flush(): TtyEvent[];
  reset(): void;
  readonly time: number;               // seconds of audio consumed
}
export type TtyEvent =
  | { kind: 'char'; char: string; code: number; shift: 'LTRS' | 'FIGS'; t0: number; t1: number; confidence: number }
  | { kind: 'shift'; shift: 'LTRS' | 'FIGS'; code: number; t0: number; t1: number; confidence: number }
  | { kind: 'framing-error'; t0: number }
  | { kind: 'signal'; state: 'silence' | 'tone' | 'voice'; mark: number; space: number; t: number };

export function eventsToText(events: TtyEvent[]): string;  // CR, LF, CR LF -> '\n'; NUL/BEL dropped
export function alternateReading(code: number, shift): string; // other page's character, for repair
export function cer(ref: string, hyp: string): { errors: number; length: number; cer: number };
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array;  // 16-bit PCM mono
export function decodeWav(bytes: Uint8Array): { sampleRate: number; samples: Float32Array }; // mono mixdown
```

Refinements of the brief's sketch: a `shift` event (DEVELOPMENT 8.4 says shift codes are emitted as events), `reset()`, `time`, the streaming `TtyEncoder`, and the helper functions. The `char` event keeps the brief's fields unchanged. NUL (code 0 in either page) and BEL (figures code 5) are emitted as `char` events so the repair layer sees every code; `eventsToText` drops them.

## Character set and normalization (MC-9, MC-10)

`tools/tables/gen.mjs` reads `US_TTY` from the `baudot` npm package (MIT, dev dependency at the root only) and writes `tables.generated.ts`. A test imports baudot.js and compares, so a hand edit fails CI. Runtime code in `packages/modem` does not depend on baudot.js.

`normalizeForTty`:
1. Split by code point (`Array.from`) so emoji are one dropped item.
2. Map `\r\n` and `\r` to `\n`; tab to space; curly quotes to `'` and `"`; en and em dashes to `-`; ellipsis to `...`; a small table of letters without decompositions (`ß` -> `SS`, `Æ` -> `AE`, `Ø` -> `O`, `Œ` -> `OE`, `Ł` -> `L`).
3. NFD-decompose, strip combining marks (U+0300-U+036F), uppercase.
4. Keep a character if it is in `TTY_CHARSET`, otherwise push the original character to `dropped`.

Output is a subset of `TTY_CHARSET`, which every step maps to itself, so the function is idempotent.

## Encoder (MC-5, MC-6)

**Codes.** `textToCodes` walks normalized text with a shift state that starts unknown. `\n` becomes CR LF. Space, CR and LF exist on both pages and never force a shift. Rules:
- The first code of a transmission is a mode code: the page of the first character that needs one, or LTRS.
- A mode code is sent before any character whose page differs from the current state.
- A counter of non-mode codes since the last mode code; when it reaches 72, the current mode code is repeated before the next code (MC-5.2: never more than 72 in a row).
- `unshiftOnSpace` (default true): after a space the encoder treats the state as unknown, so a figure after a space is preceded by FIGS again. Receivers that return to letters on a space (minimodem's default, our decoder) read it correctly, and so do receivers that do not; resending FIGS costs one code per number.
- The decoder unshifts on space too (MC-11.7, decision 20): a space code received in FIGS puts it back in LTRS. Before this change it did not, and minimodem's audio, which has no LTRS after a space, was misread (MC-2.1 failed 8 of 12). `DecoderOptions.unshiftOnSpace` (default true) turns it off.

**Framing.** Each code becomes bits `[0, b0, b1, b2, b3, b4, 1 x stopBits]` (start space, LSB first, stop mark).

**Synthesis.** Bit edges are computed from cumulative time, `edge_k = round(k * bitMs * fs / 1000)`, so rounding error never accumulates and every bit is within one sample of 22 ms (0 error at 8 and 48 kHz, at most 0.023 ms at 44.1 kHz). A phase accumulator advances by `2*pi*f/fs` per sample and is kept modulo 2*pi, so the frequency changes at an edge without a phase jump (continuous-phase FSK). The transmission is `fadeMs` of mark with a raised-cosine fade-in, the frames at full amplitude, then `fadeMs` of mark with a raised-cosine fade-out. The fades are outside the data bits and the lead-in mark doubles as a short idle-mark before the first start bit.

`TtyEncoder` keeps the shift state, the mode-code counter and the phase between `encode()` calls, so a streamed reply is one continuous-phase signal. Each `encode()` call returns a complete faded burst; callers that queue bursts back to back (the transmit queue) get one burst per call.

## Decoder (MC-4, MC-7, MC-8, MC-11)

All buffers are allocated in the constructor; `push()` loops over samples with scalar state only. Per sample:

1. **Band-pass** 1000-2200 Hz: two RBJ biquads (high-pass 1000 Hz, low-pass 2200 Hz, Q 0.707), cascaded twice.
2. **Quadrature correlators.** For f in {mark, space}: `S_f(n) = sum over the last N samples of y[k] * exp(-j*2*pi*f*k/fs)`, kept as running sums with ring buffers of the per-sample products (N = round(5 ms * fs)). Band energy `E(n) = sum y[k]^2` over the same window. Normalized tone power `P_f = 2*|S_f|^2 / N`, which equals `E` for a pure tone at f. Running sums are recomputed exactly once per second to remove floating-point drift. A 5 ms rectangular window has spectral nulls every 200 Hz, so the 400 Hz-away tone falls on the second null.
3. **Soft decision** `d = (P_mark - P_space) / (P_mark + P_space)`, in [-1, 1].
4. **Classifier.** `purity = (P_mark + P_space) / E`. Noise floor = running minimum over 2 s of the *residual* energy `E - P_mark - P_space`, sampled each 1 ms hop into 2 s / 10 ms block minima, with an absolute floor of 1e-9 per sample. State: silence if `(P_mark + P_space)/N < max(floor * 10, absFloor)` (10 dB), tone if `purity >= 0.6`, else voice.
   - Deviation from `DEVELOPMENT.md` 8.2: the floor tracks residual energy, not band energy. A TTY message has no gaps between characters (stop bits are mark), so a running minimum of band energy rises to the tone level after 2 s of continuous text and the decoder would call its own signal silence. The residual of a clean tone is near zero, so the floor stays at the noise level. Recorded in `docs/DECISIONS.md` and steering `tty-protocol.md`.
5. **Framer** (UART state machine), all times delay-compensated by D = N/2 samples (correlator centre) plus the band-pass group delay estimate:
   - *Idle.* Count consecutive non-silent samples with d < 0. When the run reaches 3 ms, a start bit is assumed at `t0 = runStart - D`. Purity is not checked on this run: it begins inside the mark-to-space transition, where purity dips to about 0.5 even for a clean tone (see decision 11).
   - *Bits.* Bit k (k = 0 start, 1..5 data, 6 first stop) is the mean of d over the middle half of `[t0 + k*Tb, t0 + (k+1)*Tb]`, accumulated as samples arrive (no history buffer: the start bit's middle half begins 5.5 ms after t0, later than the 3 ms detection point). Purity is averaged over the same windows.
   - *Early abort.* If the start bit mean is >= 0, or its mean purity is below the threshold, return to idle with no event (false start). This is where MC-4.3 ("a frame only starts on tone") is enforced.
   - *Stop.* If the stop mean is <= 0, or the frame's mean purity is below the threshold, emit `framing-error` and return to idle.
   - *Emit* the 5-bit code, LSB first, with `confidence = min |mean d|` over the 7 bits, `t1 = t0 + 7*Tb`. The framer then returns to idle; the next start edge resynchronizes it. Any stop period of at least 1 bit is accepted because the framer only checks the first stop bit.
   - The event is emitted at `t0 + 6.75*Tb + D`, before the stop bit ends, which meets MC-7 (50 ms) with margin.
6. **Baudot layer.** Shift state starts as LTRS. LTRS/FIGS codes update it and produce `shift` events; other codes produce `char` events looked up on the current page. A space code is emitted as a `char` with the current shift, then the state returns to LTRS (unless `unshiftOnSpace: false`). Each event's `shift` field is the page it was read on, so `alternateReading(code, shift)` stays exact.
7. **Signal events** every 20 ms of stream time: state, `mark` and `space` as estimated tone amplitudes `sqrt(2*P_f/N)` (0 in silence), `t`.

Event times are seconds of stream time from the first sample pushed.

Thresholds (window 5 ms, purity 0.6, run 3 ms, floor +10 dB) are constructor options so the eval and tests can tune them; tuned values go into steering `tty-protocol.md`.

## Channel simulator (`packages/channel`, MC-3)

Pure TS, seeded (`mulberry32` PRNG, Box-Muller Gaussian). Stages operate on 8 kHz `Float32Array`s; the encoder renders directly at 8 kHz, so no resampler is needed (the browser can play an 8 kHz `AudioBuffer`).

| Stage | Function |
| --- | --- |
| Telephone band | `bandLimit(x, fs)`: high-pass 300 Hz + low-pass 3400 Hz, 2nd-order biquads, twice |
| G.711 | `muLawEncode` / `muLawDecode` (ITU-T G.711 segment algorithm, written from the standard), `muLaw(x)` round trip |
| Noise | `addNoise(x, snrDb, rng)`: white Gaussian noise, band-limited to 300-3400 Hz, scaled so in-band SNR over the non-silent part of the signal equals `snrDb` |
| Frequency / timing offset | through encoder options `markHz`, `spaceHz`, `bitMs` |
| Dropouts | `dropouts(x, fs, p, rng)`: zero each 20 ms frame with probability p |
| Speech overlay | `speechLike(seconds, fs, rng)`: synthetic voiced signal (glottal pulse train, f0 100-220 Hz gliding, three formant resonators, 4 Hz syllable envelope). A synthetic signal avoids licensing a speech clip |
| Reverb | `reverb(x, fs, rt60, rng)`: exponentially decaying noise impulse response, 50 ms |
| Composition | `simulateChannel(x, fs, cfg, seed)` applies the configured stages in a fixed order: reverb, add speech, add noise, band limit, dropouts, mu-law |

## CER eval (`tools/eval/cer.ts`, MC-3)

- Reference text: a fixed 260-character passage of letters, figures and punctuation from the TTY set, plus `GA`/`SK` turns.
- Conditions: `phone` (band, mu-law, noise), `offset+` (+1% tones, 22.4 ms bits), `offset-` (-1%, 21.6 ms), `dropouts` (p = 0.01), `speech` (speech-like overlay at -10 dB relative to the TTY signal).
- SNR -12 to 30 dB in 3 dB steps; 10 seeds per point (`--quick`: 1 seed, 0/15/30 dB only). Amended 2026-12-02 (was 0-30 dB, 3 seeds).
- Writes `lab/cer.json`: `{ generatedAt, gitRev, stopBits, conditions: [{ id, label, points: [{ snrDb, cer, errors, chars }] }] }`.
- `--update-baseline` copies the result to `lab/cer-baseline.json`. Otherwise, if a baseline exists, the command exits 1 when any condition's CER at 15 dB exceeds the baseline by more than 0.005.

## Fixtures

- `tools/fixtures/make.sh` (Linux, WSL, CI) runs `minimodem --tx tdd -f <wav> --samplerate <rate>` for each line of `tools/fixtures/texts.txt` and writes `fixtures/<name>_minimodem_<rate>.wav` + `.txt`. It also writes our encoder's WAVs and decodes them with `minimodem --rx tdd` into `fixtures/<name>_ghostline_<rate>.minimodem-rx.txt` for MC-2.2.
- `tools/fixtures/make-ghostline.ts` writes `fixtures/<name>_ghostline_<rate>.wav` and channel-degraded `fixtures/<name>_ghostline-phone20db_8k.wav` with our encoder. These are honest round-trip fixtures used by the recording decoder samples; their names say they come from our encoder.
- `fixtures.test.ts` decodes every `fixtures/*.wav` and compares with its `.txt`. MC-2 tests are `it.skipIf` with a visible reason when no `_minimodem_` fixtures exist.

## Correctness properties (fast-check, fixed seed)

| ID | Property | Requirement |
| --- | --- | --- |
| P1 | For any string over `TTY_CHARSET`, `eventsToText(decode(encodeText(s, {fs})))` equals `normalizeForTty(s).text` at 8000, 44100 and 48000 Hz | MC-1 |
| P2 | `normalizeForTty(normalizeForTty(s).text)` equals `normalizeForTty(s)` text with no drops, for any Unicode string | MC-10 |
| P3 | For any string, `textToCodes` never has more than 72 consecutive non-mode codes, and starts with a mode code | MC-5 |
| P4 | For any seed, 10 s of silence, white noise (-40 to -6 dBFS) or speech-like signal produce no `char` events | MC-4 |
| P5 | For any code sequence where a frame's stop bit is forced to space, the decoder emits no `char` or `shift` for that frame | MC-11.3 |
| P6 | `normalizeForTty(s).text` only contains `TTY_CHARSET` characters, and every input character is kept, transliterated or listed in `dropped` | MC-10 |

Example tests: every character of both pages at three rates (MC-1.2); the 'E' bit pattern matches the protocol (start space, then mark, space, space, space, space, stop mark), an oracle derived from the spec rather than our decoder; bit edges and phase continuity measured on the generated signal (MC-6); 60 s silence, noise and speech-like false-alarm counts (MC-4); latency with 128-sample pushes (MC-7); source scan for DOM/Node globals (MC-8.1).

## Error handling

- `TtyDecoder` and the encoder throw `RangeError` for a non-positive or non-finite sample rate, or a sample rate below 6000 Hz (the space tone needs at least 3.6 kHz Nyquist plus margin).
- `decodeWav` throws a descriptive `Error` for non-RIFF data, unsupported formats (only PCM 8/16/24/32-bit and float32), or truncated chunks.
- NaN samples are treated as 0 so one bad block cannot poison the running sums.

## Testing strategy

Vitest + fast-check. Property tests use `fc.configureGlobal({ seed })` with a fixed seed from `vitest.setup.ts` and a bounded `numRuns` so the suite stays under about a minute. The minimodem oracle runs where minimodem exists (Linux, WSL, CI); its outputs are committed so Windows runs still check them.
