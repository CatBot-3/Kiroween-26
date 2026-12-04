# Design: tty-3d

## Overview

```text
apps/web/src/device/
  layout.ts        reference dimensions, key layout, part positions (pure data, mm, y up, +z toward the user)
  paper.ts         call turns -> printed lines (24 columns, caller upper case, you lower case)
  sfx.ts           synthesized device sounds (pure Float32Array renderers) + DeviceSounds player
  font5x7.ts       dot-matrix glyphs for the display and printer
  model.ts         three.js meshes built from layout.ts; textures injected so Node tests build it without a canvas
  cord.ts          coiled handset cord: centre curve between the phone jack and the handset, helix around it
  scene.ts         renderer, lights, camera views (fitted to the canvas shape), picking, animation
  steady.ts        minimum on and off times for lights that follow the line state
  Device3D.tsx     React wrapper: canvas, keyboard handling, view buttons, hotspot labels
  DevicePage.tsx   route /device: model, controls, status, parts guide, paper, tour mode
  device.css       styles for the page and tour mode
```

`DevicePage` is lazy-loaded by `App.tsx` like the other routes, so three.js lands in its own chunk (T3-4.2). Since the 2026-12-04 amendment the home page loads the same chunk after its hero text has rendered, and uses `scene.ts` in an opt-in stage mode (site-flow design); `/device` constructs the scene as before.

## Coordinates and reference layout (T3-1)

Units are millimetres. The desk is `y = 0`; the TTY is centred on the origin with its front edge at `z = +120.5`.

| Part | Position |
| --- | --- |
| Body | x -127..127, z -120.5..120.5, on 4 mm feet; front lip 26 mm high; keyboard plate slopes from 27 to 37 mm; display panel tilts up to 48 mm; rear deck 50 mm |
| Keys | 5 rows, 19.5 mm pitch; row offsets from the reference drawing (row 2 shifted left 0.38 key, row 4 right 0.38 key); SK, 7-wide space bar, GA in row 5 |
| Display | 20 characters, 5x7 dots, 6 mm high, in a dark window on the panel; ring flasher, signal and power lights to its left, ON/OFF rocker to its right |
| Cups | centres x = ±76, z = -69; rims at 76 mm (total height 3 in); left cup holds the TTY speaker, right cup the microphone |
| Printer | between the cups, x ±35; paper slot at the front of the cover, 58 mm paper leaning toward the user |
| Handset | ear cap in the right cup, mouth cap and cord on the left, cap spacing 152 mm |
| Telephone | desk phone to the left (centre x -330), cradle at the back, cord jack on its right side |

`model.test.ts` builds the meshes in Node and checks T3-1.2 with world bounding boxes and the analytic layout: everything at or above the desk, feet on the desk, keycaps over the plate with 3 mm travel, caps on the cup ledges, handset above the printer and behind the paper, cord samples outside both bodies in the cups pose, the cradle pose and the transfer path.

## Live state (T3-6)

The page derives a `DeviceView` from `useTtyLine` and passes it to the scene:

- display: tail of the merged call stream (as `TtyDisplay`), cut to 20 characters; all 20 cells show text, with a cursor only while there is room (`displayCells`). While a reply burst is sending, only the part already sent is shown, so the display, the keys and the tones stay in step.
- paper: `paperLines(turns)`; when a new line appears the paper feeds one line and the printer sound plays.
- keys: each newly sent character presses its key (and Shift for upper-row figures); the scene maps characters to keys with `keyForChar`.
- lights: power = device on; signal = `rxState === 'tone'`; ring flasher = ringing. The signal, sending and receive-muted lights, in 3D and in the text status, stay on at least 350 ms and off at least 150 ms (`steady.ts`), so none flashes more than twice a second (T3-2.3).
- sound waves: rings at the left cup while sending, at the right cup while receiving (a static glow with reduced motion).

## Interaction (T3-2)

- Pointer: click a key to type it, the rocker to toggle power, the handset to lift or place it. Drag orbits; a drag of more than 5 px is never a click.
- Keyboard: the canvas wrapper is a focusable `group` with a label explaining the keys. Printable keys and Enter type; arrows orbit; Page Up and Page Down zoom; Home resets the view. (`+`, `-` and `0` are TTY characters, so they type.) Shift on screen latches for one key (the reference device's sticky keys).
- HTML controls: one view button, Calibrate (the opening three-quarter view; until 2026-12-05 also Front, Back, Left, Right, Top, Underside, decision 32), Labels, part buttons that move the camera and show a label, power, Simulate incoming call, Device sounds toggle, microphone listening. (The "Put the handset in the cups / on the phone" button, the keyboard equivalent of clicking the handset, was removed on 2026-12-05, decision 32.)
- Small screens: shots are framed for the full-width desktop canvas (about 17:10). `fitShot` moves the camera back along its line of sight on narrower canvases, so the opening view shows the whole TTY and telephone on a phone. Part labels start hidden below 640 px. Taps on the canvas pick like clicks.
- Text status outside the canvas: power, tones in, sending, receive muted, ringing. The paper is also shown as `ConversationView` and incoming words go to `LiveAnnouncer`.

## Without WebGL (T3-4.1)

The 3D view, the view and part buttons and the handset control are replaced by a notice. The parts guide, power, the simulated call, microphone listening and the paper stay. There is no keyboard to type on, so the script always replies for you and "I'll type the replies" is hidden; the notice points to `/tty` for typing.

## Power and the simulated call

The rocker powers the device; typing then sends tones out of the speaker (no microphone needed). Receiving from another device needs the separate "Listen through the microphone" control (`api.startListening`). "Simulate incoming call" powers on, rings once (2 s, ring flasher lit), moves the handset to the cups, then calls `useSimulatedCall.start()`. When the call ends the handset goes back after 1.5 s.

## Sounds (T3-3)

All sounds are rendered once per sample rate into `AudioBuffer`s from pure functions in `sfx.ts` and played on the page's own `AudioContext`:

| Sound | Synthesis |
| --- | --- |
| Key down / up | 2 ms noise click, high-passed, plus a 150 Hz body thump; 4 seeded variants |
| Rocker | two clicks 6 ms apart, lower and louder |
| Printer line | stepper buzz (pulse train ~430 Hz, low-passed) under a paper-feed noise, 260 ms |
| Phone ring | electronic warbler, 2 s, 16 Hz alternation between 680 and 860 Hz |
| Handset in / out | low thud on rubber, or a soft lift |

`sfx.test.ts` runs the GhostLine decoder over each sound and over a long mix and expects no character events (T3-3.2). The player drops printer and ring sounds while `api.listening` is true (T3-3.3).

## Tour (T3-7)

`?tour` sets `data-kiosk` on `<html>`; `device.css` hides the header, footer and page text and gives the canvas the full window. A shot list keyed to call progress (ringing, handset placed, each caller turn, each reply, call ended) moves the camera and swaps a caption. Camera moves swing around their target (`interpolateShot`: distance, height angle and turn are interpolated), so a long move goes around the model instead of through it. With reduced motion the tour cuts from shot to shot. `tools/e2e/device-shots.mjs` captures the review screenshots (T3-5); with `--tour-video` it records the tour as a silent 1920x1080 WebM with Playwright (set `PLAYWRIGHT_BROWSERS_PATH` to where Playwright's ffmpeg is installed); sound is recorded by screen capture.

## Testing

- `paper.test.ts`: case rule, 24-column wrap with word division, newline and turn breaks.
- `sfx.test.ts`: finite, peak at most 1, expected durations, deterministic, no decoded characters.
- `layout.test.ts` and `model.test.ts`: T3-1.
- `DevicePage.test.tsx` (jsdom, no WebGL): fallback text, labelled controls, simulated call button.
- `steady.test.tsx`: a line state toggling 10 times a second gives at most 3 flashes in any second. `scene.test.ts`: `fitShot` keeps the width seen on narrow canvases; `interpolateShot` starts and ends on its shots and goes around the model.
- Browser, `tools/e2e/device-check.mjs <base>`: device-interact (3D keys, rocker, typing, sounds), device-call (ring flasher, handset to the cups, six turns printed, signal light and cup rings, handset back), device-tour, device-tour-reduced-motion (the intro holds still, shots are cuts), device-reduced-motion (views jump, handset jumps, receive ring steady), device-375 (touch phone: no sideways scroll, whole TTY and telephone in view, labels off, a tapped key types), device-handset-keyboard, device-lazy (three.js absent on `/decode`, `/live`, `/tty`, `/lab`, starting from `/decode` since the T3-4.2 amendment; present after the `/tty` link), device-nowebgl (Chrome with WebGL disabled: text guide, no canvas, the simulated call prints).
- `tools/e2e/device-shots.mjs` screenshots for review; the existing smoke checks still pass.
