# Tasks: tty-3d

**Preconditions.** live-audio and virtual-tty done (`useTtyLine`, `useSimulatedCall`).

**Scope.** `apps/web/src/device/`, one lazy route in `App.tsx`, a link from `/tty`, `tools/e2e/device-shots.mjs`, the `three` dependency in `apps/web`.

**Status after handoff (2026-12-04, lane 3d).** The earlier session stopped without a handoff. Checked in `gl-3d` on branch `tty-3d`: `pnpm typecheck` clean; `pnpm test apps/web/src/device` 5 files, 52 tests pass; `pnpm test` 54 files, 490 tests pass; `node tools/e2e/device-check.mjs http://localhost:5174` passes device-interact, device-call, device-tour, device-reduced-motion and device-375. Tasks are ticked only where the code exists, its tests pass and nothing the task's requirements ask for is missing.

- [x] 1. `layout.ts` reference layout and key map; `paper.ts`; tests
  - _Requirements: T3-1.1, T3-6.1, T3-6.2_
- [x] 2. `sfx.ts` synthesized sounds and player; decoder test
  - _Requirements: T3-3_
- [x] 3. `model.ts`, `cord.ts`, `font5x7.ts`: meshes for TTY, telephone, cord, desk; physical checks in `model.test.ts`
  - _Requirements: T3-1_
- [ ] 4. `scene.ts`: renderer, lights, views, picking, live state, animations, reduced motion
  - _Requirements: T3-2.3, T3-6_
  - Code exists; device-interact and device-reduced-motion pass. Missing:
    - T3-2.3 "no effect flashes more than 3 times per second" is not guaranteed: the signal light and the sound-wave rings follow the line state with no minimum on-time.
    - T3-6.1: the display shows 19 characters and a cursor, not the last 20 characters.
    - A camera move interrupted by a drag never resolves its promise.
- [ ] 5. `Device3D.tsx` and `DevicePage.tsx`: controls, status, parts guide, paper, fallback; `/device` route and link from `/tty`
  - _Requirements: T3-2, T3-4, T3-6.5_
  - Code exists; the `/device` route is in `App.tsx`; `DevicePage.test.tsx` and device-call pass. Missing:
    - No link from `/tty` to `/device`.
    - T3-2.2: the handset can only be moved with the pointer; there is no HTML control for it.
    - T3-4.1: without WebGL there is nowhere to type, so "I'll type the replies" leaves the simulated call waiting forever. No browser check runs the page without WebGL.
    - T3-4.2: nothing checks that three.js stays out of the other routes.
    - Small screens: device-375 checks only for horizontal scroll; all nine part labels are shown by default and crowd a phone-sized view.
    - `design.md` says `+`/`-` zoom and `0` resets, but those are TTY characters; the code uses Page Up, Page Down and Home. The design needs correcting.
- [ ] 6. Tour mode and `tools/e2e/device-shots.mjs`; screenshots from every side reviewed
  - _Requirements: T3-5, T3-7_
  - `?tour` (kiosk layout, captions from call progress) and `device-shots.mjs` exist; device-tour passes. Missing:
    - T3-5: the screenshots have not been rendered and reviewed.
    - The tour animates the camera even when reduced motion is set (T3-2.3).
