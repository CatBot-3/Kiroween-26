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
- [x] 4. `scene.ts`: renderer, lights, views, picking, live state, animations, reduced motion
  - _Requirements: T3-2.3, T3-6_
  - Done 2026-12-04: `steady.ts` holds line-state lights at least 350 ms on and 150 ms off (at most 2 flashes a second) for the 3D lamps, the cup rings and the text status lights; `displayCells` fills all 20 cells; an interrupted camera move resolves. device-call now checks the ring flasher, signal light, both cup rings and the handset in the cups during the call; device-reduced-motion checks that the receive ring is steady.
- [x] 5. `Device3D.tsx` and `DevicePage.tsx`: controls, status, parts guide, paper, fallback; `/device` route and link from `/tty`
  - _Requirements: T3-2, T3-4, T3-6.5_
  - Done 2026-12-04: link "See one in 3D" on `/tty`; "Put the handset in the cups / on the phone" button (removed 2026-12-05, decision 32); without WebGL the script always replies, "I'll type the replies" is hidden and the notice links to `/tty`; `fitShot` keeps the TTY and telephone in view on narrow canvases and labels start hidden below 640 px (T3-2.4, see Amendments); `design.md` corrected (Page Up, Page Down and Home; fallback; small screens). New browser checks: device-handset-keyboard, device-lazy (T3-4.2), device-nowebgl (T3-4.1); device-375 now uses a touch phone.
- [x] 6. Tour mode and `tools/e2e/device-shots.mjs`; screenshots from every side reviewed
  - _Requirements: T3-5, T3-7_
  - Done 2026-12-04: the tour cuts between shots with reduced motion (device-tour-reduced-motion); camera moves swing around their target (`interpolateShot`), because the straight-line orbit shot passed through the handset in a recorded tour; `device-shots.mjs --tour-video` records the tour as a silent WebM (65 s, 1920x1080, checked frame by frame at 9 points).
  - T3-5 review (Kiro, lane 3d; not yet the owner): all 17 shots in three poses (handset on the phone, in the cups, TTY alone), 51 PNGs in `build/device-shots/`, read as contact sheets. No part floats or passes through another; the handset sits in the cups and on the cradle, the cord runs from the mouthpiece on the left to the phone's jack, the paper clears the handset, the display shows 20 characters. At low angles the desk's far edge shows against the dark background; left as is.
