# Tasks: site-flow

**Preconditions.** tty-3d tasks 1 to 6 and errands (llm-bridge 17.1 to 17.5) on `main` (tag `pre-redesign`); the owner has approved this spec.

**Scope.** `apps/web/src/home/` (new); `apps/web/src/app/` (`App.tsx`, `styles.css`; the old `HomePage.tsx` is removed); `apps/web/index.html`; the opt-in stage mode in `apps/web/src/device/scene.ts`; `apps/web/public/home/`; `tools/e2e/` (`home-check.mjs` new; `smoke.mjs`, `device-check.mjs`, `device-shots.mjs`). No change to the logic listed in the requirements' introduction.

**Every commit.** `pnpm typecheck`, `pnpm test`, `pnpm build` and the smoke checks the task touches are green; the site is whole after each task. No new task starts after 7:30 AM Eastern; from 8:30 only verification and fixes; report by 9:30.

- [x] 1. Skeleton: the new home with every section as HTML text (hero title, sentence, Sound on toggle, scroll hint; section 1 text; 1b with sources; the three cases with purpose and "Try it" links; TRY THIS PROJECT with both paths and the two buttons); fixed nav and footer on every page; old home content removed. `smoke.mjs` `home` waits for the new heading; `home-check.mjs` with home-sections and home-375
  - _Requirements: SF-1, SF-7, SF-8.1, SF-9, SF-10.2_
  - Done 2026-12-04: `apps/web/src/home/` (HomePage, sound toggle, home.css); nav bar fixed at the top with a Menu button below 980 px; footer with every tool and the repo; `/medium?mode=` picks the first mode (decision 27). Checks: `smoke.mjs` `home` waits for the h1 GhostLine (renamed); `home-check.mjs` home-sections, home-375, run by `smoke.mjs` as home-story.
- [x] 2. One canvas: stage mode in `scene.ts`; `Stage.tsx` lazy-loaded after the hero paints; `story.ts` poses hero, tty, cups, project and try with unit tests; reduced-motion cuts; stills without WebGL (`device-shots.mjs --home`); `device-lazy` amended; home-lazy, home-nowebgl and the pose part of home-reduced-motion
  - _Requirements: SF-3, SF-2.1, SF-8.2, SF-10_
  - Done 2026-12-04: poses are drawn in slots (boxes in the layout, sticky beside the text on wide screens, in the flow on narrow ones) and timed by anchors; `cameraFor` fits a pose radius into its slot and shifts the view (`setViewOffset`). Stage mode hides the desk and the cords that run to the wall. Stills `apps/web/public/home/{hero,cups,project,try}.webp` (22 to 34 KB) from `device-shots.mjs --home`. `device-lazy` starts from `/decode` (T3-4.2 as amended, decision 26). New checks: home-lazy, home-poses, home-reduced-motion, home-nowebgl. Review screenshots: `tools/e2e/home-shots.mjs`.
- [x] 3. Simulator in section 3: hit area with `attachPointer`, typing only with focus, line engine and simulated call as on `/device`, status lights, paper, live region; the sound rules with one `DeviceSounds`; fallback without WebGL; home-sim and home-sound
  - _Requirements: SF-6, SF-2_
  - Done 2026-12-04: `Simulator.tsx`; the `try` slot is the focusable hit area (`touch-action: pan-y`); `scene.attachPointer(el, onPick)` routes its picks. The TTY switches on with the first key or call; the first key, click or call turns sound on unless the visitor used the toggle. New checks: home-sound, home-sim, home-sim-call; home-375 taps a 3D key; home-nowebgl runs the call.
- [x] 4. Signal-flow diagram: `flow.ts` with unit and property tests, `tones.ts`, `FlowDiagram.tsx` (five nodes and lines, editable text, unsupported characters, play, highlights in every node, 3D keys and signal light in step); home-diagram
  - _Requirements: SF-4, SF-2.5, SF-2.6_
  - Done 2026-12-04: `flow.ts` (codes from `textToCodes` with one shared state; times from `transmissionSeconds`), 7 unit and 4 property tests (codes equal `textToCodes`; duration equals `encodeCodes` within one sample at 8, 44.1 and 48 kHz; `codeAt` covers every code in order). `tones.ts` plays `encodeCodes` output; highlights run on `performance.now()` anchored to the tones start and step one code per frame, so none is skipped. `visual.ts` shares the 3D display between the playback and the simulator. The diagram nodes 2 and 4 are the phone and cups anchors. Check: home-diagram.
- [x] 5. Section 1 choreography: telephone and handset arrive from the side (poses phone, leave), the handset goes into the cups, the word is typed once when it lands, in step with the diagram; sounds and tones only with Sound on; reduced motion shows the end state; home-sound covers scrolling with Sound on
  - _Requirements: SF-3.4, SF-3.5, SF-2.4, SF-4.4_
  - Done 2026-12-04: the stage reports the keyframe last passed; when it reaches `cups` (and only while section 1 is on screen) the diagram plays its word once, on the audio clock with Sound on and on a silent clock without it; with reduced motion the word is put on the 3D display without moving keys. Handset up and down sounds at the ends of the transfer. The hero pose now holds until the bottom of the hero, so the TTY rides up with the title. Check: home-story-typing.
- [ ] 6. Windows for the 1-2-3 cases: `caseScripts.ts` from the real texts; loops only on screen and never with reduced motion; sticky steps on wide screens; list on narrow screens and with reduced motion; focus shows a hidden case; checks extended
  - _Requirements: SF-5_
- [ ] 7. Hero polish: letters partly in front of and partly behind the model, tilt tuned
  - _Requirements: SF-1.4, SF-3.4_
- [ ] 8. Full verification: frozen install, typecheck, test, build, bridge (mock) on 8787, preview on 4173 with `--strictPort`, every smoke check including device and medium-errand; screenshots of the home at five scroll points and of every page at 375 px and 1280 px for the owner; WORKLOG row
  - _Requirements: SF-8, SF-10_
