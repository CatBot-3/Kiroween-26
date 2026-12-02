# Tasks: recording-decoder

**Preconditions.** modem-core tasks 1-12 done (public API stable).
**Scope.** `apps/web` shell and the `/decode` route. No live audio, no transmit, no LLM.

- [x] 1. Scaffold `apps/web` (Vite + React + TS), jsdom + Testing Library for component tests, `pnpm dev` / `pnpm build`
  - _Requirements: RD-8.1_
- [x] 2. App shell: router, nav landmark, settings (theme, text size, persisted), disclaimer footer, styles with focus rings and reduced motion; placeholder pages for routes of later specs
  - _Requirements: RD-8_
- [x] 3. `transcript.ts` with tests (lines, timestamps, raw/clean, low confidence)
  - _Requirements: RD-7, RD-5.4_
- [x] 4. Fixture transcripts equal their `.txt` (RD-2) and 5-minute speed test (RD-1)
  - _Requirements: RD-1, RD-2_
- [x] 5. `audioFile.ts` (OfflineAudioContext at 16 kHz, mono) and `decode.worker.ts` + `runDecode.ts` with progress
  - _Requirements: RD-1.2, RD-4.1, RD-6.1_
- [x] 6. `DecodePage` and `Transcript`: drop zone, file picker, samples, status live region, progress, empty and error states, toggle, copy, download
  - _Requirements: RD-3, RD-4.2, RD-5, RD-6, RD-7_
- [x] 7. Component tests: empty state, transcript list, toggle, no network during user-file decode
  - _Requirements: RD-3, RD-4, RD-5_
- [x] 8. Production build passes and serves `/decode` (checked with `tools/e2e/smoke.mjs` in headless Chrome; recorded in WORKLOG)
  - _Requirements: RD-6_
