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
- [ ] 6. Real phone line and PB-1.1
  - [x] 6.1 Setup notes for a Twilio number (`apps/bridge/README.md`). Line set up by the owner on 2026-12-05 (decision 31): Twilio number (510) 288-0375, voice webhook (HTTP POST) to the bridge's `/twilio/voice` on Render, Auto-attendant mode as the fictional clinic's front desk, mock provider. Steps and settings, without secrets, in `docs/DEPLOY.md`, "Live: phone line and bridge on Render"
  - [ ] 6.2 PB-1.1: a 3-turn call from a TTY (or `/tty` held to a phone), with the CER of the caller's decoded text recorded in `docs/WORKLOG.md`. Open: the owner's first test call from `/tty` succeeded (WORKLOG row 73), but its turns and CER were not recorded, so PB-1.1 is not measured yet
  - _Requirements: PB-1.1_
