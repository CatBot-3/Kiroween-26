# Tasks: modem-core

**Preconditions.** Node 24+, pnpm 9. No other spec required.
**Scope.** `packages/modem`, `packages/channel`, `tools/tables`, `tools/fixtures`, `tools/eval`, `fixtures/`, `lab/`. No UI, no network code.

- [x] 1. Scaffold the pnpm workspace, `packages/modem`, `packages/channel` and Vitest + fast-check at the root
  - Root `package.json` scripts `test`, `eval:cer`, `fixtures`; `pnpm-workspace.yaml`; strict `tsconfig.base.json`; `vitest.config.ts` with fixed fast-check seed
  - _Requirements: MC-8.3_
- [x] 2. Generate the US_TTY tables from baudot.js
  - [x] 2.1 `tools/tables/gen.mjs` writes `packages/modem/src/tables.generated.ts`; `tables.ts` lookups; `TTY_CHARSET`
  - [x] 2.2 Test: committed tables equal baudot.js `US_TTY`
  - _Requirements: MC-9_
- [x] 3. `normalizeForTty`
  - [x] 3.1 Implementation with transliteration table and dropped list
  - [x] 3.2 Property tests P2 (idempotent) and P6 (output in charset, every input accounted for)
  - _Requirements: MC-10_
- [x] 4. Encoder
  - [x] 4.1 `textToCodes` with mode codes, 72-code repeat, unshift-on-space option
  - [x] 4.2 Property test P3 (mode-code spacing)
  - [x] 4.3 `encodeCodes` / `encodeText` / `TtyEncoder`: continuous-phase FSK, cumulative bit edges, fades, -6 dBFS, configurable stop bits
  - [x] 4.4 Tests: bit durations within 0.1 ms and phase continuity at 8, 44.1, 48 kHz; 'E' bit pattern from the protocol
  - _Requirements: MC-5, MC-6_
- [x] 5. Decoder front end: biquads, band-pass, quadrature correlators with running sums, classifier with residual noise floor
  - _Requirements: MC-4.3, MC-8.2, MC-11.5_
- [x] 6. Framer and Baudot layer: start-bit detection, middle-half bit means, early abort, stop and purity checks, shift events, char events with confidence
  - _Requirements: MC-11_
- [x] 7. Round trip
  - [x] 7.1 Example test: every character of both pages at 8, 44.1 and 48 kHz
  - [x] 7.2 Property test P1 at the three rates; streaming with 128-sample blocks gives the same events as one push
  - _Requirements: MC-1, MC-8.3_
- [x] 8. Robustness of the classifier
  - [x] 8.1 Property test P4 (silence, noise, speech-like produce no characters)
  - [x] 8.2 60 s false-alarm tests for silence, white noise and speech-like signal
  - [x] 8.3 Property test P5 (stop bit forced to space never yields a character)
  - _Requirements: MC-4, MC-11.3_
- [x] 9. Streaming latency test with 128-sample pushes, and DOM/Node-free source scan
  - _Requirements: MC-7, MC-8_
- [x] 10. `eventsToText`, `alternateReading`, `cer`, WAV encode/decode with tests
  - _Requirements: MC-11, MC-3_
- [x] 11. `packages/channel`: PRNG, band limit, mu-law, noise at in-band SNR, dropouts, speech-like, reverb, `simulateChannel`; determinism test
  - _Requirements: MC-3.4_
- [x] 12. `tools/eval/cer.ts`: sweep, `lab/cer.json`, baseline check, `--quick`, `--update-baseline`; first baseline committed
  - _Requirements: MC-3.1, MC-3.2, MC-3.3_
- [ ] 13. Fixtures
  - [x] 13.1 `tools/fixtures/make.sh` (minimodem both directions) and `texts.txt`
  - [x] 13.2 `tools/fixtures/make-ghostline.ts`; commit our-encoder fixtures
  - [x] 13.3 `fixtures.test.ts`: decode every committed fixture; MC-2 checks skip with a visible reason when minimodem output is absent
  - [ ] 13.4 Run `pnpm fixtures` with minimodem (Linux, WSL or CI) and commit the `_minimodem_` fixtures; confirm decision 8 (stop bits). Blocked on this machine: no minimodem
  - _Requirements: MC-2_
