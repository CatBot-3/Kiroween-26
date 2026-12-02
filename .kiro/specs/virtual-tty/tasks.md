# Tasks: virtual-tty

**Preconditions.** live-audio done (line engine, components).
**Scope.** `apps/web/src/tty/`, styles, `dev:https` script. No change to the line engine API.

- [x] 1. `simulatedCall.ts` script runner with abort and manual mode; tests
  - _Requirements: VT-2_
- [x] 2. `TtyDisplay` (one-line scrolling) and lights
  - _Requirements: VT-4.2, VT-4.3, VT-5_
- [x] 3. `TtyKeyboard`: letters/figures pages, GA, SK, space, newline; physical keyboard capture
  - _Requirements: VT-4.1, VT-4.4_
- [x] 4. `TtyPage`: power, display, lights, keyboard, paper, simulate call controls; responsive styles
  - _Requirements: VT-2, VT-3, VT-4, VT-5_
- [x] 5. Over-the-air simulation test (VT-1.2 proxy)
  - _Requirements: VT-1.2_
- [x] 6. Component test and browser check (simulated call, 375 px)
  - _Requirements: VT-2, VT-3_
- [ ] 7. `dev:https` for phone testing (done); VT-1.1 manual phone-to-laptop test by the owner, CER recorded in WORKLOG (open: needs a phone and a person)
  - _Requirements: VT-1.1_
