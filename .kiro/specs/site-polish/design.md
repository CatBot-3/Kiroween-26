# Design: site-polish

## Overview

```text
apps/web/src/app/TopBar.tsx      new: the bar, the More and Aa popovers, the bar height variable
apps/web/src/app/App.tsx         routes get bar labels and a group (task or more); renders TopBar
apps/web/src/app/settings.tsx    SettingsControls unchanged in behaviour; shown inside the Aa popover
apps/web/src/app/styles.css      tokens (colours, type scale, spacing), card style, bar
apps/web/src/home/storyClock.ts  new: one damped story position for the stage and the DOM
apps/web/src/home/story.ts       arcs, rotation lead, beat timing (pure, unit tested)
apps/web/src/home/Stage.tsx      draws the clock's position; part highlights; the node-4 pointer
apps/web/src/home/HomePage.tsx   beats in sticky frames (wide screens with motion), hero layers
apps/web/src/home/FlowDiagram.tsx  nodes lit one at a time, zoomed wave with labels and playhead
apps/web/src/home/UseCases.tsx   shorter window; window, stepper and text in one frame
apps/web/src/home/Simulator.tsx  Simulate incoming call under the TTY, one line of help
apps/web/src/device/scene.ts     key timing, click on the key's bottom, stage highlights, pixel ratio 2
apps/web/src/device/device.css, apps/web/src/home/home.css
```

No logic file changes (site-flow's list). `scene.ts` changes are presentation: the key timing applies on `/device` too, so both TTYs feel the same; T3-1 to T3-7 stay true.

## Top bar (SP-1)

```text
[GhostLine]  Answer a call  AI on the line  Try a TTY  More v        [speaker] [Aa]
                                                       +-----------------+   +--------------------+
                                                       | Virtual TTY     |   | High contrast      |
                                                       | Decode a record |   | Text size  A A A   |
                                                       | Lab             |   +--------------------+
```

- `<nav aria-label="Main">` holds the three task links and the More disclosure (APG disclosure navigation: a button with `aria-expanded` and `aria-controls`, then a list of links). The checks' "Main" navigation keeps every route.
- One `usePopover()` hook for More, Aa and the narrow Menu: open state, Escape closes and focuses the button, a pointer down outside closes, focus leaving the container closes, a route change closes.
- The sound button is the existing `SoundToggle` with its label visually hidden (name "Sound on", class `nav-sound`), on the home page only: the other pages have no page-wide sound state, and `/device` keeps its own device sounds toggle (T3-3.4).
- The Aa popover holds `SettingsControls` (High contrast with `aria-pressed`, Text size radios) as a labelled group.
- Narrow (below 900 px; sooner at text sizes m and l): a Menu button opens a panel with all six links; the More button is not shown there and its links are listed in the panel.
- A `ResizeObserver` writes the bar's height to `--bar-h` on `html`. `scroll-padding-top`, every sticky `top` and the hero's top padding use it.
- On `/` an `IntersectionObserver` on the hero sets `data-over-hero` on the header: the solid background is a pseudo-element whose opacity goes to 0 (opacity only). The home `main` moves up by `--bar-h`, so the hero starts under the bar.

## Visual system (SP-2)

Tokens in `styles.css`, phosphor theme (contrast on `--bg` #050b07):

| Token | Use | Value | Ratio |
| --- | --- | --- | --- |
| `--fg` | body text, headings | #ece7dc warm off-white | 16.1 |
| `--muted` | secondary text | #b9b3a6 | 9.5 |
| `--accent` | links, active, interactive, wave | #8ef0a4 green | 14.3 |
| `--amber` | LEDs, warnings, focus ring | #ffbd59 | 12.0 |
| `--cream` | second accent (TTY body) | #e8d9b5 | 14.2 |
| `--line` | card border | #26382d | decorative |
| `--control` | input and button borders | #5f8f70 | 5.3 |

On the card background (#0b1410) every text token stays above 8.9:1.

High contrast maps every token to white or yellow on black. One card (`.panel` and the cards built like it): `--panel` background, one 1px `--line` border, 14 px radius, generous padding; inner blocks use a tint (`--tint`) instead of a border. Type scale: `--step-0` 1rem body, `--step-1` 1.2rem h3, `--step-2` 1.55rem h2, `--step-3` 2.1rem h1; mono headings, sans body; `max-width: 65ch` on running text (the sans `ch` is wider than an average letter, so about 70 letters). The glow token is used only by the hero title.

## Motion (SP-3)

### One damped story position

`StoryClock` (main chunk, so it also drives the DOM without WebGL) measures the anchors as before (`storyAt`), giving a target `k + t`. Every frame the shown position moves by `1 - exp(-dt / 0.12 s)` of the distance to the target, frame-rate independent and without overshoot. A gap of more than 1.2 keyframes is closed at once to 1.2 first, so an anchor jump does not replay the whole story. The loop stops when the shown position is within 0.0005 of the target; scroll, resize and layout changes wake it. With reduced motion the shown position is the target. The stage exposes `data-pose`, `data-progress` (shown) and `data-settled`; story events (the word typed in the cups) need both the target and the shown position in their section, so a jump past section 1 types nothing.

### Pinned beats (wide screens with motion)

Pinned mode is on when the window is at least 980 x 700 px, motion is allowed and the text size is the default; otherwise the page flows as now. In pinned mode each column of a story pair is one sticky frame below the bar; the beats of that column are stacked in it and the frame is followed by spacers that hold the anchors (`data-anchor`), so scrolling moves the anchors while the text stays put.

```text
story-left (TTY left)                         story-right (TTY right)
  slot  | frame: [intro] [flow] [why]           frame: [project]  | slot
        | spacers: tty phone cups n1..n5 flow    spacers: project 1 2 3 project-end
        |          leave
```

Beat timing in keyframe units (`beatsAt(pos)` in `story.ts`, unit tested): intro shown from `tty` until shortly after `cups`; the flow beat from there to `leave`, lighting node i at evenly spaced points; why from `leave`. A beat enters only after the outgoing one has left (CSS: outgoing opacity transition 160 ms, incoming delayed 160 ms, then children staggered 80 ms). Hidden beats have opacity 0 and no pointer events but stay in the accessibility tree. A keyboard focus inside a hidden beat shows it (`:focus-within`) and scrolls to its anchor.

### Flights

`flyArc(a, b, t)` replaces `flyBox`: the box centre follows a quadratic Bezier through a control point at the outer corner (sideways first, then down), with ease-in-out on the whole path; size follows the same eased value. Rotation (azimuth, elevation, roll) uses `lead(t)`, reaching each value about 10% of the flight earlier than the position. No curve overshoots, and damping cannot overshoot.

As built (task 3): pinned mode needs at least 1200 x 780 px, motion allowed and text size s; the text column takes 7 of 12 parts so the diagram and the case text fit. A mostly sideways flight gets a low hump (8% of its width). The stage draws a flight between each slot's box at its own anchor: a sticky slot where it sticks, any other slot where it is when the page reaches that anchor, shifted by the clock's lag while holding; so a pair scrolling away never drags the TTY up and back down. The hero's title, sentence and buttons fade as the TTY takes off (the `hero` anchor is at the top of the hero in pinned mode), and the Try section's text fades in once it has landed (opacity only there, so the simulator's box never moves). On narrow screens the box still changes slot off screen, but the camera keeps turning, so the TTY scrolls into Try still turning. The bar is transparent only until the hero's content reaches it.

### Keys and sounds

`scene.ts`: down 40 ms, hold, up 90 ms (a key pressed again while moving starts from where it is). The key-down click is scheduled on the audio clock to land at the bottom of the travel; the key-up tick at the top. The diagram puts each character on the display when its key reaches the bottom. The handset's seat sound plays at gain 0.6.

### Cost

Stage pixel ratio `min(devicePixelRatio, 2)`. The scene already renders only when something changed; the clock's loop and the scene's highlight fades stop when settled. CSS animations move only `transform` and `opacity` (the wire flow, the step track fill and the bar background become transform or opacity).

## Sections (SP-4)

- Hero: pose `hero` larger, lower and rolled about 10 degrees; the title is behind the canvas, covered on its lower third; a soft radial shadow sits between the title and the canvas. The front copy of the title goes (the overlap is one layer now). One short line under the title.
- Signal flow: nodes compact enough for the five to fit the frame at 1280 x 800. `data-lit` (0 to 5) from the beat; node i is lit when lit >= i; a connector is a line scaled from 0 to 1 (transform) as its node lights. The stage highlights parts by node: 1-2 keys, 3 left cup, 4 left cup and handset, 5 telephone and handset (emissive fade in the scene, stage mode only). Playing lights every node.
- Node 4: a sentence and, in pinned mode with WebGL, a leader line from the node to the left cup's projected position, drawn by the stage with transforms.
- Wave: a track of 8 bits per code (start, 5 data, 2 stop), 3.5 codes wide in view; mark drawn in green with fewer cycles, space in cream with more cycles, a 1 or 0 under every bit and the character above its bits; a playhead and the track move by transform with the tone clock. `.wave-now` still marks the code being sent.
- What this project is: window body about 11 rem; in pinned mode the frame holds the heading, the window, the stepper and the case text; a step change fades the old case out before the new one fades in.
- Try: three columns on one top line; the simulator's help is one line; "Simulate incoming call" is `primary` and directly under the TTY; the two links beside it become secondary buttons.

## Testing

- Unit: `story.test.ts` gains `flyArc` (ends, no overshoot, sideways first), `lead`, `beatsAt`; `storyClock.test.ts` (damping converges without overshoot, frame-rate independence, gap cap, reduced motion).
- Browser: every home and device check stays. Changes allowed by SP-5.1, each listed in the WORKLOG: link names in `device-lazy` (renamed) and opening More first (moved); `home-sections` opens More before reading the nav (moved) and checks the hero's decorative layer instead of the removed front copy; `scrollToAnchor` waits for `data-settled`; `home-diagram` scrolls to the flow beat before pressing Play (the diagram moved into its own beat).
- A contrast walk over every page in both themes (throwaway script) before the visual-system commit.
