# Tasks: voice-mode

**Preconditions.** live-audio and virtual-tty done.

**Scope.** `apps/web/src/voice/`, `apps/web/src/live/`, `useSimulatedCall` extracted from `apps/web/src/tty/TtyPage.tsx`, optional controlled draft on `TransmitBox`. No change to `packages/` or the line engine.

- [x] 1. `speech.ts`: `ttyToSpeech`, `PhraseChunker`; examples and properties
  - _Requirements: VM-1.1, VM-1.2_
- [x] 2. `spoken.ts`: `parseSpoken`, `pauseReason`; examples and properties
  - _Requirements: VM-2.2, VM-2.3, VM-3.1_
- [x] 3. `useSpeechOut`: local voice only, speaking state, cancel
  - _Requirements: VM-1.3, VM-1.5, VM-5.2_
- [x] 4. `useSpeechIn`: engine check (local, downloadable, cloud, unsupported), consent, install, pause and resume with 400 ms delay, restart on end
  - _Requirements: VM-2.1, VM-2.4, VM-3, VM-4_
- [x] 5. `TransmitBox` optional controlled draft; `useSimulatedCall` extracted from `TtyPage`
  - _Requirements: VM-2.1, VM-6_
- [x] 6. `/live` voice panel and practice call; component tests with fake speech APIs
  - _Requirements: VM-1, VM-2, VM-3.3, VM-4, VM-5, VM-6_
- [ ] 7. Browser check with fake speech engines (`live-voice` in `tools/e2e/checks.mjs`, done); practice call by voice in real Chrome with a real microphone, and a real TTY call, by the owner (open)
  - _Requirements: VM-1.1, VM-2.2, VM-3.1_
