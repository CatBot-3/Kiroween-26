# Tasks: phone-bridge

**Preconditions.** F1-F6 done and tagged (`git tag f1-f6`). llm-bridge pipeline available.
**Scope.** `apps/bridge/src/phone/`, `RxCore` move to `packages/medium`. No web UI.

- [x] 1. Move `RxCore` to `packages/medium` (web re-exports); tests still pass
  - _Requirements: PB-3.1_
- [x] 2. `twilio.ts`: signature validation, stream token, TwiML; tests
  - _Requirements: PB-4.1, PB-4.2_
- [x] 3. `call.ts`: PhoneCall receive, transmit with marks and mute, turns, Medium pipeline, emergency hang-up
  - _Requirements: PB-2, PB-3_
- [x] 4. Simulated call test (PB-1.2 proxy, PB-2)
  - _Requirements: PB-1.2, PB-2_
- [x] 5. `ws.ts` and server routes, call cap, kill switches, logs; integration test
  - _Requirements: PB-4_
- [ ] 6. Setup notes for a Twilio number (`apps/bridge/README.md`, done); PB-1.1 real call by the owner, CER in WORKLOG (open: needs a Twilio account, a number and a TTY)
  - _Requirements: PB-1.1_
