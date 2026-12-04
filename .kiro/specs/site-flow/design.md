# Design: site-flow

## Overview

```text
apps/web/src/home/
  HomePage.tsx     route /: every section as HTML, the sound state, lazy-loads the stage after the hero paints
  story.ts         pure: pose table, keyframes from anchors, pose at a scroll position, reduced-motion cuts
  flow.ts          pure: text -> characters, Baudot codes, shifts and a schedule
  tones.ts         TonePlayer: one AudioBufferSourceNode per playback, progress from the audio clock
  FlowDiagram.tsx  section 1: the signal-flow diagram
  UseCases.tsx     section 2: window, 1-2-3 steps, the three cases
  caseScripts.ts   the three cases and the lines of their windows, built from the app's own texts
  Stage.tsx        lazy chunk: fixed canvas host, TtyScene in stage mode; reads scroll in requestAnimationFrame
  Simulator.tsx    lazy chunk: section 3, focusable hit area, line engine, simulated call, status, paper
  visual.ts        VisualMux: the diagram's playback and the simulator share the 3D display and lights
  sound.tsx        the sound choice and the Sound on toggle
  env.ts           WebGL and reduced-motion checks without three.js
  home.css
apps/web/src/app/App.tsx       fixed nav and footer on every page; '/' renders home/HomePage
apps/web/src/device/scene.ts   opt-in stage mode (below); /device constructs the scene as before
apps/web/public/home/*.png     stills of each pose for browsers without WebGL
tools/e2e/home-check.mjs       SF-10 checks, base URL as first argument, run by smoke.mjs
```

`HomePage` imports nothing from three.js. After the first paint it calls `import('./Stage.tsx')`, which shares the three.js chunk with `/device` (SF-3.2, T3-4.2 as amended). Every other route still never loads three.js.

## Layering

```text
z 0  the hero h1 (GHOSTLINE)                 behind the model
z 1  .stage: fixed, inset 0, transparent canvas, pointer-events none, aria-hidden
z 2  section content: text, diagram, cases, simulator controls and its hit area
z 3  an aria-hidden copy of the title with some letters visible (task 7); the fixed nav
```

No ancestor of the h1 creates a stacking context, so the h1 at z 0 sits behind the canvas while the rest of the content sits in front. Text that can overlap the model on narrow screens sits on an opaque panel.

## Scroll and poses (SF-1.3, SF-3.4, SF-3.5)

The page never listens to wheel or touch events and never calls `preventDefault` on scrolling. A passive `scroll` listener and `resize` schedule one `requestAnimationFrame`, which reads `scrollY` and sets the stage pose.

As built: each keyframe has an anchor (`data-anchor`, an element in the flow; `data-anchor-narrow` markers inside the slots on narrow screens) and a slot (`data-slot`, the box the TTY is drawn in: sticky beside the text on wide screens, in the flow on narrow ones; in section 3 the simulator's hit area). Every frame the stage measures them: a pose is reached when its anchor's centre crosses the middle of the viewport, and between two anchors the pose and the box are interpolated. A flight between two slots goes sideways first (`flyBox`); on narrow screens it is a cut halfway, while both slots are off screen. With reduced motion the keyframe is the last of its section, with no progress. A second `project` keyframe at the end of section 2 holds the TTY still while the cases are read. `story.ts` holds this as pure functions (`storyAt`, `mixPose`, `flyBox`, `cameraFor`) with unit tests.

| Pose | Anchor | TTY on screen | Telephone | Handset |
| --- | --- | --- | --- | --- |
| hero | hero | centre, large, rolled about 8 degrees, overlapping the title | off stage | on the phone |
| tty | start of section 1 | left of centre | off stage | on the phone |
| phone | section 1 | left of centre | on the desk, left of the TTY | on the phone |
| cups | end of section 1 | left of centre | on the desk | in the cups; the word is typed |
| leave | section 1b | left, turning | on the desk | back on the phone |
| project | section 2 | right of centre | off stage | off stage with the phone |
| try | section 3 | centre, facing the visitor, keyboard large | off stage | off stage |

A pose is `{ shot, shiftX, shiftY, roll, phone, handset }`: the camera shot (as on `/device`), where the shot's target is drawn on the canvas (`camera.setViewOffset`, so the model moves across the screen without changing its perspective), the camera roll, the telephone's distance off stage (0 on the desk, 1 off stage to the left) and the handset's progress from the phone to the cups (`transferPose`). Narrow screens (canvas aspect below 1) use a second table: the TTY centred and smaller, in the upper part of the screen where the text is below it.

The telephone slides along the desk (y = 0), so nothing floats. The phone group, the handset and the coiled cord move by the same offset, so the cord stays attached; at offset 0 they are exactly the tty-3d poses.

## Scene stage mode (`apps/web/src/device/scene.ts`)

Opt-in through `new TtyScene(host, { ..., stage: true })`. Without it the scene behaves as before, so T3-1 to T3-7 are unchanged on `/device`.

- Renderer with `alpha: true`, no scene background; the desk is hidden and a shadow-only plane keeps the contact shadows.
- OrbitControls disabled and no pointer listeners on the canvas; the canvas has `pointer-events: none`, so wheel and touch always scroll the page (SF-3.3).
- `setStage(pose)` applies a pose; the scene still renders only when something changed.
- `attachPointer(el)` adds the existing pick handlers (a drag over 5 px is never a click) to an HTML element and returns a function that removes them. The simulator's hit area uses it.
- Pixel ratio capped at 1.5 on the home page.

## Sound (SF-2)

```text
choice: 'default' | 'on' | 'off'        'default' plays like 'off' and means the visitor has not used the toggle
toggle():          on -> off, otherwise -> on
requestSound():    default -> on        (play control, a simulator key, Simulate incoming call)
```

- One `DeviceSounds` for the page, `enabled` follows the toggle. Its audio context is created on the first sound it plays, so none exists before the toggle or a visitor action (SF-2.1).
- Story playback (section 1) with the toggle off runs on `performance.now()`: keys, display and highlights move, and no audio context is created.
- The play control and the simulator always play their TTY tones (T3-3.4: the toggle covers device sounds). The simulator's line engine creates its audio context on the first key or call, as on `/device`.
- Turning sound on happens inside a click or key press, so the device sounds' and the tones' audio contexts are created and resumed right then; Safari starts audio only from a gesture.
- When the handset reaches the cups (keyframe `cups`, only while section 1 is on screen) the diagram plays its word once; it re-arms when the handset leaves the cups.
- No microphone is offered on the home page; `sounds.micLive` still follows the line engine (T3-3.3).

## Signal-flow diagram (SF-4)

`flow.ts`:

```ts
buildFlow(text): { chars: FlowChar[]; codes: FlowCode[]; duration: number; dropped: string[] }
// FlowChar: the character typed, what the TTY sends for it (upper case) or dropped, its codes
// FlowCode: code, 5 data bits in sending order, kind ('char' | 'LTRS' | 'FIGS'), char index, start and end (s)
codeAt(flow, t): number   // index of the code being sent t seconds after the start, or -1
```

- Built with `textToCodes(ch, {}, state)` for each character with one shared `CodeState`, so the codes are exactly `textToCodes(text)`; property test.
- Times come from the encoder: lead-in `transmissionSeconds(0) / 2`, one code `transmissionSeconds(1) - transmissionSeconds(0)` (176 ms with 2 stop bits). The duration equals `encodeCodes(codes, { sampleRate }).length / sampleRate` within one sample; property test.
- `tones.ts` renders `encodeCodes(codes, { sampleRate: ctx.sampleRate })` into an `AudioBuffer`, starts it 50 ms ahead and reports `ctx.currentTime - t0`, so highlights follow the audio clock.

`FlowDiagram.tsx` lays out five nodes as cards with ports, joined by SVG lines (horizontal on wide screens, vertical when narrow):

1. Text: a labelled text field (`HELLO GA`); characters with no TTY code are underlined, marked "not sent" and listed in words.
2. Baudot: one cell per code: the character, its 5 bits as filled and empty dots plus digits, LTRS and FIGS cells labelled as shifts.
3. Tones: mark 1400 Hz, space 1800 Hz, 45.45 baud, the frame of the code being sent (start bit, 5 data bits, stop bits) and the duration.
4. Cups and handset: a drawn TTY cup with the handset over it, after the sketch; while sending, the cup shows rings (a steady glow with reduced motion).
5. Sound wave: a button "Play the tones" drawn as the wave for the whole text (narrow cycles for space, wide for mark); the segment being sent is highlighted.

The character being sent is outlined and underlined in nodes 1 and 2 and marked in node 5, so colour is never the only cue. The status line says "Playing HELLO GA, 1.6 s" and then "Sent". If the stage is loaded, each character code presses its 3D key and the signal light stays lit for the burst.

## Use cases (SF-5)

Wide screens, motion allowed: section 2 is three viewport heights tall with a sticky frame. Left: the window, the 1-2-3 step buttons (`aria-current` on the shown step) and the three cases stacked in one grid cell. The case shown has opacity 1; the others have opacity 0 and no pointer events but stay in the accessibility tree, and focusing one of their links shows that case (SF-5.3). The step shown follows scroll progress through the section; a step button scrolls to its anchor.

Narrow screens, or reduced motion: the three cases one after another, each window showing its last frame.

Each window is a small browser window frame (title bar with the route) drawing lines of a conversation in turn: TTY lines type at about 6 characters a second, then the frame holds and starts again. Texts come from the real scripts: the scripted caller (`SCRIPTED_CALL`), the AI disclosure as the bridge sends it, and `ERRAND_CALL`. Each window has `role="img"` and a text alternative. Its loop runs only while it is on screen and never with reduced motion.

"Try it" links: case 1 `/live`; case 2 `/medium?mode=attendant`; case 3 `/medium?mode=assistant`. `MediumPage` takes its first mode from `?mode=` and keeps Assistant as the default (decision 27).

## Simulator (SF-6)

- The hit area is a focusable element (`role="group"`, label and help text) over the box where the `try` pose draws the TTY. It has `touch-action: pan-y`, so vertical swipes scroll the page and taps pick keys through `attachPointer`.
- Its `keydown` handler types printable keys and Enter, as `Device3D` does; it does not capture Tab, arrows or Page keys. Nothing else on the page listens to typing (SF-6.2).
- The state is composed as on `/device`: `useTtyLine`, `useSimulatedCall` (with "I'll type the replies"), `displayTail` and `paperState` into `scene.setVisual`, `useSteady` lights, reply bursts typed on the keys, the status lights as text, the paper as `ConversationView`, `LiveAnnouncer`. The TTY switches on with the first key or call.
- Without WebGL: the still of the `try` pose, Simulate incoming call, the paper, the script always replies, and a link to `/tty` (T3-4.1).

## Navigation and footer (SF-7)

- The site header becomes a small bar fixed at the top of every page: brand (home link), the "Main" nav with the six tools (labels as today), High contrast and Text size, and on the home page the Sound toggle. Below 760 px the links and settings fold into a "Menu" disclosure button.
- `/device?tour` still hides the header and footer (`html[data-kiosk]`).
- Footer: the current sentences without "Audio is processed on this device and never uploaded." (decision 27), plus "It has not yet been tested with TTY users.", links to every tool and to `https://github.com/CatBot-3/Kiroween-26`.

## Without WebGL (SF-3.6)

`tools/e2e/device-shots.mjs --home` opens `/?shot=<pose>` (transparent page, stage only) and writes `apps/web/public/home/<pose>.png`. Without WebGL the home page shows each still in its section (`alt=""`: the text says the same) and never creates a canvas.

## Testing

- `story.test.ts`: keyframes from anchors, interpolation, holds before and after, cuts with reduced motion.
- `flow.test.ts` and `flow.prop.test.ts`: shifts shown, unsupported characters dropped and listed; codes equal `textToCodes`; duration equals `encodeCodes`; `codeAt` is monotonic and covers every code.
- `HomePage.test.tsx` (jsdom, no WebGL): sections and headings in order, links, footer text, the toggle off by default.
- Browser, `tools/e2e/home-check.mjs <base>` (13 checks): home-sections, home-375 (no sideways scroll on every page, 18 px text, a tapped key types, the menu), home-lazy (h1 before three.js), home-poses (every anchor reaches its pose, interpolation, the canvas ignores input), home-reduced-motion (end states, no progress), home-sound (no audio context while scrolling the whole page before Sound on), home-sim (focus, type, click a key, keys move, typing elsewhere sends nothing), home-sim-call, home-diagram (edit, shifts, dropped characters, play, highlight order in every node, 3D keys), home-story-typing (silent without Sound on, with sounds after it, nothing with reduced motion), home-cases (window loop, steps by scroll and buttons, focus shows a case, reduced-motion list), home-text-size (both larger sizes, both themes, 375 and 1280 px), home-nowebgl (stills, no canvas, the call prints). `tools/e2e/home-shots.mjs` takes review screenshots.
- Changed checks: `smoke.mjs` `home` waits for the new heading; `device-check.mjs` `device-lazy` opens `/decode` first instead of `/` (T3-4.2 as amended) and still checks `/decode`, `/live`, `/tty` and `/lab`.
