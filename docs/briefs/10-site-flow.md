# Brief 10: site-flow

**Goal.** The home page becomes one scroll-driven story: what a TTY is, why it still matters, what GhostLine does on each side of a call, and a way to try it without leaving the page. The site's flow is rebuilt around that page: a small fixed nav and a footer that reach every tool. Features and the logic under them stay as they are, and every route keeps working. Decision 22 (linear on `main`, one session); the tag `pre-redesign` marks the last commit before this work.

The owner's sketch of the signal-flow diagram: `docs/briefs/10-site-flow-sketch.jpg` (a TTY node with an output port at its cup, a line to the handset, the handset to the telephone, and a line up to a sound-wave node).

## The story, in scroll order

0. **Hero.** A huge title, GHOSTLINE, with the 3D TTY slightly tilted and partly overlapping the letters: some letters in front of the model, some behind. One sentence under it says what GhostLine is. A "Sound on" button and a scroll hint.
1. **What is a TTY.** As the visitor scrolls, the TTY moves from the centre to left of centre; the telephone and its handset arrive from the side; the handset drops into the TTY's cups; keys go down as a word is typed, with key sounds and the TTY tones. Beside it, the signal-flow diagram.
1b. **Why it still matters**, in two or three lines: the people still on a TTY in 2026 are mostly the ones the internet did not reach; almost no one they call has a TTY; the FCC has proposed ending TTY relay mandates. Sources: README, "Why a TTY in 2026".
2. **What this project is.** The handset leaves and the TTY moves to the right. On the left, a small window with a 1-2-3 slider under it; each step is one use case, with its purpose and a "Try it" link. The window shows each case as a short looping animation or a still of that page.
   1. A TTY user calls you: answer by voice (`/live`, decision 19, the main feature).
   2. No one can answer: an AI front desk answers (`/medium`, Auto-attendant, decision 20).
   3. The TTY user's own assistant runs an errand: a message to a saved contact, sent only after they type Y (`/medium` errands, decision 21).
3. **Try this project.** The TTY comes back to the centre with the words TRY THIS PROJECT.
   - No TTY: "Try the web simulator". The 3D TTY in the centre becomes the interface: the visitor clicks its keys or types on the keyboard, the 3D keys move with each character, with sound, and the simulated call works as on `/device`. Next to it, two buttons: "Answer a TTY call by voice" (`/live`) and "Let an AI answer" (`/medium`).
   - Have a TTY: "A phone number for TTY users is planned; it is not live yet." No number is shown until one works. Never suggest it reaches emergency services or a relay service.
4. **Footer.** Not a relay service; not for emergencies (call 911 directly); not yet tested with TTY users. Links to every tool (`/live`, `/medium`, `/tty`, `/device`, `/decode`, `/lab`) and the GitHub repository.

## Signal-flow diagram (section 1)

Nodes joined by lines, laid out as a design element after the sketch:

text (editable, default `HELLO GA`) -> Baudot (each character as its 5-bit code, letters/figures shifts shown, unsupported characters marked) -> tones (1400 Hz mark, 1800 Hz space, 45.45 baud, about 6 characters a second) -> the TTY's cups and the handset -> sound wave.

Clicking the sound wave plays the real tones for the current text, made by the encoder in `packages/modem` (no recorded files), and highlights the character being sent in every node. Editing the text updates every node. If the 3D model is on screen, the same playback drives its keys and signal light. Sound and motion never carry information alone: every sound has a visible counterpart.

## Constraints

1. Native scroll, no scroll-jacking: scroll position only drives animation (scroll-linked progress with `requestAnimationFrame` and `IntersectionObserver`). All text is real HTML in reading order; the canvas is decoration plus the simulator.
2. Browsers do not start audio from scrolling. Sound starts only after the visitor presses "Sound on", or clicks or types in the simulator; default off. Reuse the device sounds toggle (T3-3.4).
3. One WebGL canvas for the whole page, reusing the tty-3d model, scene, sounds and camera-move code in `apps/web/src/device/`. It loads after the hero text has rendered. Without WebGL the page shows the text and static images (rendered with `tools/e2e/device-shots.mjs`), and the simulator falls back as T3-4.1 says. This changes T3-4.2 (three.js only on `/device`): tty-3d amendment, decision row from the owner.
4. `prefers-reduced-motion`: nothing flies; each section shows its end state; nothing flashes more than 3 times a second (T3-2.3).
5. At 375 px: no sideways scroll, readable text, the simulator usable by touch (T3-2.4). 1280 px is checked too.
6. Keystrokes reach the simulator only while it has focus; typing anywhere else sends nothing.
7. Device sounds still never decode as a TTY character (T3-3.2); printer and ring stay muted while a microphone is live (T3-3.3).
8. Every route stays: `/live`, `/medium`, `/tty`, `/device` (and `/device?tour`), `/decode`, `/lab`. A small fixed nav reaches them from anywhere.
9. Logic unchanged: `packages/`, `apps/bridge/`, `apps/web/src/audio/` except `components.tsx`, `apps/web/src/voice/`, and the hooks and clients in `apps/web/src/medium/`. In `apps/web/src/device/` scroll poses may be added and the scene reused, but T3-1 to T3-7 stay true.
10. No new dependencies without the owner's approval (three.js is already there; no animation library).
11. README, SUBMISSION and AGENTS.md are not edited; DECISIONS only when the owner states a decision. GhostLine is never presented as a relay service or a way to reach 911. The AI disclosure and every safety text stay as they are.
12. Browser checks: a selector in `tools/e2e/` changes only when its element moved or was renamed, never to weaken a check, and each change is listed in the WORKLOG row. New checks for the home: every section present as text; no sound before "Sound on"; the diagram plays and highlights; the simulator types and moves keys; reduced motion shows end states; no sideways scroll at 375 px.

## Out of scope

New features; any change to the logic listed in constraint 9; a phone number; new dependencies; redesigning the tool pages beyond the shared nav and footer.

## Open questions for the owner

1. The "Have a TTY" line: is "A phone number for TTY users is planned; it is not live yet." the whole block, with no number, sign-up or date?
2. llm-bridge task 17.6 (a), `/medium` opening in Auto-attendant as decision 20 says: part of this spec or not? Use case 2 links to it.
3. The decision row for the T3-4.2 amendment (three.js on the home page after the hero text).

## Acceptance criteria (draft)

- SF-1 The story: sections 0 to 4 in order, all text real HTML in reading order, native scroll.
- SF-2 Sound off by default; scrolling never starts it; every sound has a visible counterpart.
- SF-3 One canvas, loaded after the hero text; scroll poses; reduced-motion end states; static images without WebGL.
- SF-4 The signal-flow diagram: editable text, every node updates, real tones, the sent character highlighted in every node and on the 3D keys.
- SF-5 The three use cases with windows, the 1-2-3 slider and "Try it" links.
- SF-6 The simulator in section 3: click, type, touch, simulated call; keystrokes only with focus.
- SF-7 Fixed nav and footer on every page; every route kept.
- SF-8 375 px and 1280 px; keyboard, labels, contrast, text size.
- SF-9 Claims and safety texts.
- SF-10 Browser checks for the new home; existing checks keep what they prove.

## Prompt for Kiro

> Create a Requirements-First feature spec named `site-flow` from `docs/briefs/10-site-flow.md` and its sketch. Reuse the tty-3d scene, model, sounds and camera moves, `useTtyLine`, `useSimulatedCall` and the modem encoder. Keep the brief's IDs (SF-1 to SF-10). Order the tasks so the site is whole and shippable after each one. Write the tty-3d amendment for T3-4.2.
