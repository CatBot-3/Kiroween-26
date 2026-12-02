# Tasks: live-audio

**Preconditions.** modem-core and recording-decoder (app shell) done.
**Scope.** `apps/web/src/audio/`, `apps/web/src/live/`. No LLM, no phone line.

- [x] 1. `rxCore.ts` (decoder, mute windows, clock mapping) with tests for LA-3
  - _Requirements: LA-3, LA-1.2_
- [x] 2. `rx.worklet.ts` processor and the message protocol
  - _Requirements: LA-1, LA-3_
- [x] 3. `txQueue.ts` with back-to-back scheduling and encoder reset after idle; test the scheduling helper
  - _Requirements: LA-7.4_
- [x] 4. `capture.ts` and `support.ts`: constraints, settings check, error mapping, Safari and capability detection; tests
  - _Requirements: LA-2, LA-4, LA-6.2_
- [x] 5. `line.ts` (TtyLine: graph, mic, sim input, mute posting, listeners) and `useTtyLine.ts` (state, latency median)
  - _Requirements: LA-1, LA-3, LA-6.1_
- [x] 6. `turns.ts` with tests
  - _Requirements: LA-8_
- [x] 7. Components: SignalIndicator, LevelMeters, ConversationView, TransmitBox (preview, Enter, GA/SK), DevicePicker, MicPanel, LiveAnnouncer
  - _Requirements: LA-5, LA-6, LA-7, LA-8_
- [x] 8. `LivePage` and component tests
  - _Requirements: LA-4.3, LA-7.2, LA-7.3_
- [x] 9. Headless Chrome check with a fake microphone: text appears, latency median < 300 ms, receive muted while sending
  - _Requirements: LA-1, LA-3, LA-5_
