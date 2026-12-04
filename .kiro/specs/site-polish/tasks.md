# Tasks: site-polish

**Preconditions.** site-flow tasks 1 to 8 on `main` (`52ee0a6`); the owner's brief 11 (2026-12-04, about 07:20 Eastern) is the approval to build, in this order.

**Scope.** `apps/web/src/app/` (`App.tsx`, `TopBar.tsx` new, `styles.css`), `apps/web/src/home/`, presentation code in `apps/web/src/device/` (`scene.ts`, `device.css`), `apps/web/public/home/` stills, `tools/e2e/` (only as SP-5.1 allows). No change to the logic listed in site-flow's introduction. No new dependencies. Nothing pushed.

**Every commit.** `pnpm typecheck`, `pnpm test`, `pnpm build` and the browser checks the task touches are green; the site is whole after each task; screenshots at 1280 and 375 px go to the owner.

- [x] 1. Top bar on every page: wordmark, three task links, More (Virtual TTY, Decode a recording, Lab), sound icon on the home page, Aa popover with High contrast and Text size; Escape closes and returns focus; Menu on narrow screens; transparent over the hero; `--bar-h` for `scroll-padding-top` and sticky offsets; TRY THIS PROJECT and the Tones card no longer under the bar at their story positions
  - _Requirements: SP-1, SP-5.1_
  - Done 2026-12-04: `app/TopBar.tsx` (one `usePopover` for Menu, More and Aa; `data-fold` below 900, 1100 or 1440 px for text sizes s, m and l; `--bar-h` from a `ResizeObserver`; `data-over-hero` from an `IntersectionObserver`). The `try` anchor is a marker that meets the bar with the section's top; the `phone` and `cups` anchors sit on the wires above their nodes. New check `site-bar`; `home-sections` and `device-lazy` open More first, and `device-lazy` uses the new link names.
- [x] 2. Visual system in CSS only: tokens, off-white body text, green for signal, amber and cream accents, glow only on the hero title, one card style without nested borders, type scale, 70-character lines, more spacing; contrast walk in both themes
  - _Requirements: SP-2_
  - Done 2026-12-04: `styles.css`, `home.css`, `device.css` only. Tokens as in the design table, plus `--tint` for blocks inside a card; a green accent bar above page and section titles; fieldsets are plain groups except a top-level one (the card on `/medium`). Contrast walk (`build/review/contrast.mjs`, not committed): every visible text element and control border on the 7 routes, both themes, at 1280 and 375 px, passes; it cannot see text over the WebGL canvas.
- [x] 3. Motion system on the home page: `StoryClock` with damping, pinned beats on wide screens, arcs with rotation lead, text reveals with an 80 ms stagger after landings, handset seat sound, key timing in step with click and display, continuous camera into Try, pixel ratio 2, idle when settled; unit tests
  - _Requirements: SP-3, SP-5.1_
  - Done 2026-12-04: `home/storyClock.ts` (`damp`, `StoryClock`), keyframes `flow` and `leave-end` (holds), `BEATS`, `beatAt`, `flowProgress`, `easeInOut`, `lead`, `movePose`, `flyArc` in `story.ts`; `Stage.tsx` draws the clock's position; `HomePage.tsx` pins the beats (markers and tracks), sets `data-on`, `data-hero-on`, `data-try-on`, and scrolls to a hidden beat on keyboard focus; `UseCases` portals its spacers into the track; `scene.ts` `keyDepth` (40 ms down, 90 ms up, click at the bottom, tick at the top, pixel ratio 2); `KEY_DOWN`/`KEY_UP` in `layout.ts`; the diagram and the simulator show a character when its key reaches the bottom. Unit tests: `storyClock.test.ts`, new cases in `story.test.ts` and `scene.test.ts`. Check changes: `scrollToAnchor` and the interpolation read wait for `data-settled`; `home-diagram` scrolls to the `flow` beat before Play.
- [ ] 4. Sections: hero overlap and short line; signal-flow nodes lit one at a time with connectors and model highlights, node 4 pointing at the model, zoomed wave with labels and playhead; shorter case window with stepper and text in view; Try columns aligned, one line of help, Simulate incoming call under the TTY; stills regenerated
  - _Requirements: SP-4, SP-5.2_
- [ ] 5. Full verification: frozen install, typecheck, test, build, bridge (mock) on 8787, preview on 4173, every smoke check; screenshots for the owner; WORKLOG row
  - _Requirements: SP-5_
