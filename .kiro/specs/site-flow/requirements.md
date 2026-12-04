# Requirements: site-flow

Source brief: `docs/briefs/10-site-flow.md`, with the owner's sketch `docs/briefs/10-site-flow-sketch.jpg`. IDs SF-1 to SF-10 come from the brief. Reuses the tty-3d scene, model, sounds and camera moves (`apps/web/src/device/`), `useTtyLine` and the shared components (live-audio), `useSimulatedCall` (virtual-tty) and the modem encoder (`textToCodes`, `encodeCodes`). Decision 22: linear work on `main`.

## Introduction

The home page `/` becomes one scroll-driven story in five parts: a hero, what a TTY is (with a signal-flow diagram), why it still matters, what GhostLine does (three use cases), and a place to try it (a 3D simulator). One 3D TTY travels through the story on a single canvas and becomes the simulator at the end. A small fixed nav and a footer reach every tool from every page.

Out of scope: new features; any change to `packages/`, `apps/bridge/`, `apps/web/src/audio/` (except `components.tsx`), `apps/web/src/voice/` and the hooks and clients in `apps/web/src/medium/`; a phone number; new dependencies.

## Requirements

### Requirement SF-1: The story

1. THE home page SHALL present, in this order: the hero (0); what is a TTY, with the signal-flow diagram (1); why it still matters (1b); what this project is (2); try this project (3); the footer (4).
2. THE text of every section SHALL be real HTML in reading order, with one `h1` (GhostLine, shown as GHOSTLINE) and one `h2` per section. THE canvas SHALL be hidden from assistive technology; the simulator is reached through a labelled HTML element (SF-6.5).
3. THE page SHALL scroll natively. Scroll position SHALL only drive animation. THE page SHALL NOT intercept wheel, touch or keyboard scrolling, SHALL NOT snap, and SHALL change the scroll position only WHEN the visitor activates a link or a step control.
4. THE hero SHALL show the title, one sentence saying what GhostLine is, a "Sound on" toggle (SF-2) and a scroll hint that is a link to section 1.
5. Section 1b SHALL say, in two or three lines with links to the sources in the README section "Why a TTY in 2026", that the people still on a TTY are mostly the ones the internet did not reach, that almost no one they call has a TTY, and that the FCC has proposed ending TTY relay mandates.
6. Section 3 SHALL be headed TRY THIS PROJECT and SHALL offer two paths: "No TTY: try the web simulator" (SF-6) with two links styled as buttons, "Answer a TTY call by voice" (`/live`) and "Let an AI answer" (`/medium`); and "Have a TTY" with the TTY number (510) 288-0375 and what SF-9.2 requires next to it. (Amended 2026-12-05, see Amendments.)

### Requirement SF-2: Sound

1. WHEN the home page opens, sound SHALL be off: no audio context is created and nothing plays.
2. Scrolling SHALL never start sound. Sound starts only WHEN the visitor presses "Sound on", presses the diagram's play control, or clicks, taps or types in the simulator.
3. "Sound on" SHALL be a toggle button with `aria-pressed`: the home page's form of the tty-3d device sounds toggle (T3-3.4), off by default. THE same toggle SHALL be reachable from the fixed nav anywhere on the home page.
4. WHILE the toggle is on, story events (the handset landing in the cups, the word typed in section 1) SHALL play their device sounds and TTY tones. WHILE it is off, they SHALL play nothing and keep every visual counterpart.
5. WHEN the visitor presses the diagram's play control, or sends a character or starts a call in the simulator, THE page SHALL play the TTY tones of that action even if the toggle is off, as on `/device` (T3-3.4). IF the visitor has not used the toggle yet, THE toggle SHALL turn on; IF the visitor turned it off, it SHALL stay off.
6. Every sound SHALL have a visible counterpart at the same time: a moving key, the highlighted character, the signal light or a text status.
7. Device sounds SHALL never decode as a TTY character (T3-3.2), and WHILE a microphone is live, printer and ring sounds SHALL stay muted (T3-3.3).

### Requirement SF-3: One 3D stage

1. THE home page SHALL use one WebGL canvas for the whole page, built from the tty-3d model, scene, sounds and camera moves. T3-1 to T3-7 SHALL stay true on `/device`.
2. THE home page SHALL load three.js and create the canvas only after the hero text has rendered (tty-3d T3-4.2 as amended). The hero text SHALL be readable before three.js has loaded.
3. THE canvas SHALL never receive pointer, wheel or touch events. In the simulator, clicks and taps reach the model through an HTML element that lets vertical swipes scroll the page.
4. As the visitor scrolls, THE TTY SHALL take these poses, interpolated with scroll progress: hero, centred and tilted, overlapping the title; section 1, left of centre, with the telephone and handset arriving from the side and the handset going into the cups; section 2, the handset leaving and the TTY right of centre; section 3, centred and facing the visitor.
5. WHEN `prefers-reduced-motion` is set, nothing SHALL fly: each section SHALL show its end state, changing by a cut when the visitor reaches the next section, and no effect SHALL flash more than 3 times a second (T3-2.3).
6. IF WebGL is unavailable, THE page SHALL show the same text with a static image of each pose, rendered by `tools/e2e/device-shots.mjs` and committed, and the simulator SHALL fall back as T3-4.1 says (SF-6.6).

### Requirement SF-4: Signal-flow diagram

1. Section 1 SHALL show nodes joined by lines, after the owner's sketch: text (editable, default `HELLO GA`) -> Baudot (each character as its 5-bit code, LTRS and FIGS shifts shown) -> tones (1400 Hz mark, 1800 Hz space, 45.45 baud, about 6 characters a second) -> the TTY's acoustic cups and the handset -> sound wave.
2. WHEN the text changes, every node SHALL update: characters, codes, shifts, duration and the drawn sound wave.
3. WHEN the visitor activates the sound-wave node (a button), THE page SHALL play the tones for the current text, rendered at the audio context's sample rate by the encoder in `packages/modem` (no recorded files), and SHALL highlight the character being sent in every node, in step with the audio.
4. IF the 3D model is on screen during playback, THE same playback SHALL press its keys and light its signal light in step.
5. Characters with no TTY code SHALL be marked in the text and Baudot nodes, SHALL NOT be sent, and THE page SHALL say in words which characters were left out.
6. THE text field SHALL be labelled, the play control SHALL be a button with a text label and a text status ("Playing", "Sent"), and the highlighted character SHALL be shown by more than colour.
7. WHERE the screen is narrow, THE nodes SHALL stack vertically, joined by lines.

### Requirement SF-5: Use cases

1. Section 2 SHALL show a small window and a 1-2-3 step control under it. Each step SHALL show one use case in the window (a short looping animation of real text, or a still of the page), its purpose and a "Try it" link: (1) a TTY user calls you: answer by voice, `/live`; (2) no one can answer: an AI front desk answers, `/medium?mode=attendant`, which opens with Auto-attendant selected; (3) the TTY user's own assistant runs an errand, a message to a saved contact sent only after they type Y, `/medium?mode=assistant`.
2. Scrolling through section 2 SHALL move through the steps. Activating a step control SHALL scroll to that step.
3. All three cases SHALL be in the HTML in reading order. WHEN a link in a case that is not shown receives focus, THAT case SHALL be shown.
4. WHEN `prefers-reduced-motion` is set, OR the screen is narrow, THE three cases SHALL be shown one after another, each window showing the end state of its animation.
5. Each window SHALL be an image to assistive technology (`role="img"` with a text alternative). Its loop SHALL run only while it is on screen and never with reduced motion.

### Requirement SF-6: Simulator

1. WHEN the visitor reaches section 3, THE TTY in the centre SHALL become the interface: clicking or tapping a 3D key, or typing on the keyboard while the simulator has focus, SHALL send that character as TTY tones, and the 3D key SHALL move with each character, with sound (SF-2.5).
2. Keystrokes SHALL reach the simulator only while it has focus. Typing anywhere else on the page SHALL send nothing.
3. THE simulator SHALL offer "Simulate incoming call" and "Stop simulated call", working as on `/device`: the `useSimulatedCall` script, the ring flasher, the display and printer showing the call, and the script replying for the visitor unless "I'll type the replies" is checked.
4. Every audio event SHALL have a text status outside the canvas (power, ringing, tones in, sending, receive muted), and incoming words SHALL go to the polite live region.
5. THE simulator SHALL be a focusable HTML element with a label that says how to use it. Tab SHALL move out of it (no keyboard trap).
6. IF WebGL is unavailable, THE simulator SHALL fall back as T3-4.1 says: a static image instead of 3D keys, the simulated call still prints as text, the script always replies, and a link to `/tty` for typing.
7. ON a screen 375 px wide, THE 3D keys SHALL work by touch, and vertical swipes over the TTY SHALL scroll the page.

### Requirement SF-7: Navigation and footer

1. A small fixed nav SHALL be on every page. It SHALL reach the home page, `/live`, `/medium`, `/tty`, `/device`, `/decode` and `/lab`, and SHALL keep the High contrast and Text size controls.
2. Every route SHALL keep working: `/live`, `/medium`, `/tty`, `/device`, `/device?tour` (which still hides the site chrome), `/decode`, `/lab`.
3. THE footer on every page SHALL say that GhostLine is not a relay service, is not for emergencies (TTY users call 911 directly) and has not yet been tested with TTY users, and SHALL link to every tool and to the GitHub repository. The existing footer sentences SHALL stay as written, except "Audio is processed on this device and never uploaded.", which is removed (decision 27).
4. THE skip link, the page titles and the focus move on route changes SHALL work as before.

### Requirement SF-8: Screens and accessibility

1. ON a screen 375 px wide, THE home page and every other page SHALL not scroll sideways, and body text SHALL be at least 18 px.
2. ON a screen 1280 px wide, THE text of sections 1 to 3 SHALL sit beside the TTY, not under it.
3. Every control SHALL work from the keyboard with a visible focus ring and have a screen-reader label. Contrast SHALL meet WCAG 2.2 AA in both themes, and no information SHALL rely on colour alone.
4. At each text size step, THE home page SHALL stay readable without sideways scroll.

### Requirement SF-9: Claims and safety

1. THE site SHALL never present GhostLine as a relay service or as a way to reach 911 or other emergency services. THE AI disclosure and every safety text SHALL stay as they are.
2. THE "Have a TTY" block SHALL show no phone number until one works. WHEN one works, THE block SHALL show it with these facts: an AI demo front desk for a fictional clinic answers, not a person; it is not a relay service; for emergencies, call 911 directly from your TTY; callers who use a voice phone hear only TTY tones. (Amended 2026-12-05, see Amendments.)

### Requirement SF-10: Browser checks

1. A new file `tools/e2e/home-check.mjs`, taking the base URL as its first argument and run by `smoke.mjs`, SHALL check: every section present as text; no audio context and no sound while scrolling the whole page before "Sound on"; the diagram plays and highlights each character in order; the simulator types and moves keys; with reduced motion each section shows its end state; no sideways scroll at 375 px; three.js loads on `/` only after the hero heading is in the page.
2. Existing checks SHALL keep proving what they prove. A selector SHALL change only when its element moved or was renamed, and each change SHALL be listed in the WORKLOG row.

## Amendments

- 2026-12-04, about 07:20 Eastern, the owner's polish pass (brief 11, spec `.kiro/specs/site-polish/`, decision 28): the nav of SF-7.1 becomes the top bar of SP-1 (three task links, a More menu, High contrast and Text size in an Aa popover; every route still reached). The hero of SF-1.4 and task 7 becomes one layer: the TTY covers the lower third of the title with a soft shadow, and the aria-hidden front copy of the title goes (SP-4.1). Node 4 of SF-4.1 no longer draws the cups; it points at the model (SP-4.3). The design's pixel-ratio cap on the home page becomes 2 (SP-3.8).
- 2026-12-04, at the owner's review (decision 27): llm-bridge task 17.6 (a) is not part of this spec. Use case 2 and "Let an AI answer" link to `/medium?mode=attendant`; `MediumPage` reads `mode` from the address for its first selection only, and `/medium` still opens in Assistant mode (SF-5.1). The footer sentence "Audio is processed on this device and never uploaded." is removed (SF-7.3). The "Have a TTY" sentence of SF-1.6 is a placeholder until a number works. T3-4.2 as amended is decision 26.
- 2026-12-05, the owner's message (decision 31): the phone line works, so the placeholder of SF-1.6 ("A phone number for TTY users is planned; it is not live yet.") is replaced by the number (510) 288-0375, a `tel:` link, and the facts SF-9.2 now lists. SF-9.1 is unchanged: the block says GhostLine is not a relay service and sends emergencies to 911 on the caller's own TTY. The checks change with it: `HomePage.test.tsx` and `home-sections` in `tools/e2e/home-check.mjs` now expect the number and the facts, and `home-sections` still fails on any other phone number on the page.
