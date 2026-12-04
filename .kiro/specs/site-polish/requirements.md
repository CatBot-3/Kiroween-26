# Requirements: site-polish

Source brief: `docs/briefs/11-site-polish.md` (the owner's message of 2026-12-04, about 07:20 Eastern). It polishes what site-flow built (`.kiro/specs/site-flow/`): the site chrome, the visual system, the home page's motion and four of its sections. Every site-flow requirement stays true except where an amendment below says otherwise.

## Introduction

The owner reviewed the site-flow build and found the motion rough and the top bar confusing. This spec changes how the site looks and moves, not what it does: every feature, route and safety text stays, and the logic listed in site-flow's introduction is not touched.

Out of scope: new features; tool pages beyond the shared chrome and the visual system; new dependencies.

## Requirements

### Requirement SP-1: Top bar

1. THE bar SHALL show, left to right: the GhostLine wordmark linking to `/`; three task links "Answer a call" (`/live`), "AI on the line" (`/medium`) and "Try a TTY" (`/device`); a "More" disclosure button holding Virtual TTY (`/tty`), Decode a recording (`/decode`) and Lab (`/lab`); and on the right the tools.
2. THE tools SHALL be one sound icon button and one "Aa" button. THE sound button SHALL be a speaker icon with `aria-pressed` and the name "Sound on", showing the same state as the hero's Sound on toggle (SF-2.3); it SHALL appear where there is a sound state to control, the home page. THE "Aa" button SHALL open a small popover with High contrast and Text size.
3. THE "More" and "Aa" buttons SHALL have `aria-expanded`. WHEN Escape is pressed inside one, it SHALL close and focus SHALL return to its button. Clicking outside, moving focus out or changing route SHALL close it. Both SHALL work by keyboard alone.
4. WHERE the screen is too narrow for the links (or the text size is larger), THE links SHALL fold into a "Menu" disclosure that lists all six; the wordmark and the tools stay in the bar.
5. ON the home page THE bar SHALL be transparent while it is over the hero and solid after it.
6. Nothing on any page SHALL sit under the bar: `scroll-padding-top` SHALL be the bar's measured height, sticky elements SHALL stick below it, and at the home page's story positions no heading SHALL be covered (TRY THIS PROJECT and the Tones card are covered now).

### Requirement SP-2: Visual system

1. Body text SHALL be a warm off-white. Green SHALL be used only for signal: heading accents, links, interactive and active states, and the sound wave. Amber SHALL mark the LED-like indicators and warnings; the TTY's cream SHALL be a second accent.
2. Glow (text shadow or light bloom) SHALL appear only on the hero title.
3. Cards SHALL share one style with one border; an element inside a card SHALL NOT draw a second box border (controls such as inputs and buttons keep theirs).
4. THE type scale SHALL be set in one place: monospace for headings, sans-serif for body text. Running text SHALL be at most about 70 characters a line. Spacing between blocks SHALL increase.
5. Text contrast SHALL meet WCAG 2.2 AA (4.5:1, 3:1 for large text) in both themes, and control boundaries 3:1. High contrast SHALL still turn every colour into white or yellow on black.
6. This requirement SHALL be met with CSS alone.

### Requirement SP-3: Motion on the home page

1. THE 3D stage and the story's DOM states SHALL follow one damped story position that moves a fraction of the way to the scroll target each frame, so a stepped mouse wheel never makes the model jump. With reduced motion there SHALL be no damping and each section SHALL show its end state (SF-3.5).
2. WHERE the screen is wide and motion is allowed, each story beat SHALL sit in a sticky stage: the beat's text stays in place and scrolling advances that beat's timeline. Elsewhere the page SHALL read as a normal flowing document, as now.
3. Flights between slots SHALL follow arcs with ease-in-out; rotation SHALL lead translation slightly; landings SHALL settle with no overshoot.
4. One main motion at a time: objects land, then text reveals with an 80 ms stagger; outgoing text leaves before incoming text enters.
5. THE handset SHALL lift, arc over and lower into the cups, and its landing SHALL play a soft seat sound (only with Sound on, SF-2.4).
6. Keys SHALL go down in about 40 ms and come up in about 90 ms; the key click and the character on the display SHALL come when the key reaches the bottom.
7. THE camera SHALL move continuously from the use cases into the Try section, with no cut between the three-quarter view and the top view.
8. DOM animation SHALL use only transforms and opacity. THE pixel ratio SHALL be capped at 2. Nothing SHALL be rendered while nothing moves.

### Requirement SP-4: Sections

1. Hero: the TTY SHALL be larger and lower, tilted 8 to 12 degrees, covering the lower third of the title's letters, with a soft shadow on them; one short line SHALL sit under the title.
2. Signal flow: in its sticky stage the five nodes SHALL light one at a time as the visitor scrolls, each connector drawing as its node activates, and the 3D model SHALL highlight the matching part (keys for Text, the left cup for Cups and handset).
3. Node 4 SHALL NOT draw the cups; it SHALL point at the model's left cup instead (in words where the model is not beside it).
4. THE sound wave SHALL be zoomed so three or four characters fill its width, mark and space SHALL be coloured differently and told apart without colour, each character SHALL be labelled above its bits, and a playhead SHALL move with the audio.
5. What this project is: a shorter window whose transcript types out line by line; the 1-2-3 stepper and its text SHALL be in the same viewport as the window.
6. Try: the three columns SHALL be aligned; the simulator SHALL have one line of instructions; "Simulate incoming call" SHALL be the main button, right under the TTY.

### Requirement SP-5: Checks and stills

1. Every existing browser check SHALL keep proving what it proves. A selector SHALL change only when its element moved or was renamed, and each change SHALL be listed in the WORKLOG row.
2. THE stills for browsers without WebGL SHALL be regenerated when a pose changes (SF-3.6).
3. After each task, screenshots at 1280 and 375 px SHALL be shown to the owner.

## Amendments

(none yet)
