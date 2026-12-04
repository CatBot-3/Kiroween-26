# Brief 11: site-polish

**Goal.** A visual polish pass on the home page and the site chrome, after the owner's review of the site-flow build (screenshots in `build/redesign-shots/`): the motion feels rough and the top bar is confusing. Every feature, route and safety text stays. Source: the owner's message of 2026-12-04, about 07:20 Eastern, in four ordered tasks; the site must be whole after each one, with screenshots at 1280 and 375 px for the owner.

## 1. Top bar (all pages)

Left: the GhostLine wordmark (home). Then three task links: "Answer a call" (`/live`), "AI on the line" (`/medium`), "Try a TTY" (`/device`). A "More" menu with Virtual TTY (`/tty`), Decode a recording (`/decode`) and Lab (`/lab`). Right: one sound icon button (speaker, `aria-pressed`, the same state as the hero's Sound on) and one "Aa" button that opens a small popover with High contrast and Text size (button with `aria-expanded`, Escape closes and returns focus, works by keyboard). On the home page the bar is transparent over the hero and solid after it. Nothing on any page may sit under the bar: `scroll-padding-top` is the bar height, and the headings covered now are fixed (TRY THIS PROJECT, the Tones card).

## 2. Visual system (all pages, CSS only)

Body text warm off-white, not green. Green only for signal: headings' accents, links, interactive and active states, the sound wave. Amber for the LED and warnings; the TTY's cream as a second accent. Glow only on the hero title. One card style with one border, no nested borders; more spacing; a clear type scale (mono for headings, sans for body) and lines of at most about 70 characters. Contrast at least WCAG AA everywhere, and High contrast still works.

## 3. Motion system (home)

Smooth the scroll input: animation follows a damped progress value (it moves a fraction of the way to the target each frame), so stepped mouse wheels do not make the model jump. Each story beat sits in a sticky stage, so scrolling advances that beat's timeline instead of scrolling content past an idle model. Flights follow arcs with ease-in-out; rotation leads translation slightly; landings settle without visible bounce. One main motion at a time: objects land, then text reveals with an 80 ms stagger; old content leaves before new content enters. The handset lifts, arcs over and lowers into the cups, with a soft seat sound. Keys go down fast (about 40 ms) and come up slower (about 90 ms), in step with the click and the display. The camera moves continuously into the Try section, with no cut from the three-quarter view to the top view. Only transforms and opacity are animated in the DOM; the pixel ratio is capped at 2; nothing renders when nothing moves.

## 4. Sections (home)

- **Hero.** The overlap is intentional: a larger TTY, lower, tilted 8 to 12 degrees, covering the lower third of the letters, with a soft shadow on them; one short line under the title.
- **Signal flow.** Inside the sticky stage the five nodes light one at a time and each connector draws as its node activates; the 3D model highlights the matching part (keys for Text, the left cup for Cups and handset). The 2D cups drawing in node 4 goes; node 4 points at the model instead. Sound wave: zoomed so three or four characters fill the width, mark and space coloured differently, each character labelled above its bits, and a playhead that moves with the audio.
- **What this project is.** A shorter window with the transcript typing out line by line, and the 1-2-3 stepper and its text in the same viewport as the window.
- **Try.** The three columns aligned; one line of instructions; "Simulate incoming call" as the main button right under the TTY.

## Constraints (the rules already followed)

1. Each commit green: `pnpm typecheck`, `pnpm test`, `pnpm build` and the browser checks the task touches.
2. Logic files untouched: `packages/`, `apps/bridge/`, `apps/web/src/audio/` except `components.tsx`, `apps/web/src/voice/`, the hooks and clients in `apps/web/src/medium/`. tty-3d T3-1 to T3-7 stay true on `/device`.
3. A selector in `tools/e2e/` changes only when its element moved or was renamed, and each change is listed in the WORKLOG row. Never weaken a check.
4. Reduced motion keeps end states (SF-3.5).
5. No new dependencies. Never push.
6. GhostLine is never presented as a relay service or a way to reach 911; the AI disclosure and every safety text stay as they are.

## Out of scope

New features; tool pages beyond the shared chrome and the visual system; README, SUBMISSION and AGENTS.md.

## Prompt for Kiro

> Create a feature spec named `site-polish` from `docs/briefs/11-site-polish.md`. Keep the four tasks in the owner's order and make the site whole after each. Amend site-flow where a clause changes.
