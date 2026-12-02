# Design: virtual-tty

## Overview

```text
apps/web/src/tty/
  TtyPage.tsx        route /tty: device frame, display, lights, keyboard, paper, simulate call
  TtyDisplay.tsx     one-line scrolling display (last N characters of the call, both directions)
  TtyKeyboard.tsx    on-screen keys; physical keys captured while the device is focused
  simulatedCall.ts   pure script runner: caller turns from fixtures, scripted replies, cancellable
  overTheAir.test.ts simulated acoustic channel proxy for VT-1
```

The page uses `useTtyLine()` from live-audio. Nothing in the line engine changes.

## Behaviour

- **Power** button (`aria-pressed`): on = `startListening()`; off = `stopListening()` and clear the queue. If the microphone fails the error from the hook is shown and the device stays usable for the simulated call.
- **Typing**: while powered on (or during a simulated call in manual mode), each key calls `api.send(char)` at once. The transmit queue plays bursts back to back and keeps the shift state; after 1 s idle the next key starts with a mode code (live-audio design). `Enter` sends `\n`. Physical keys are captured by a `keydown` listener on the device element (`tabIndex=0`, `role="application"` is avoided; the element is a labelled `group` and the keys are real buttons, so screen readers keep their normal keys). Characters outside the TTY set are ignored with a short notice.
- **Display**: a single line showing the last characters of a merged stream of incoming and outgoing text (outgoing in a different style plus `>` prefix markers at turn starts, so colour is not the only cue). It is `aria-hidden`; the **paper** below it (`ConversationView`) carries the content for assistive tech, and `LiveAnnouncer` announces incoming words.
- **Lights**: Power, Tones, Voice, Sending, Muted. Each is a dot plus a word; lit state is also conveyed by the text "on"/"off" in a visually hidden span.

## Simulated call (VT-2)

`runSimulatedCall({ play, send, wait, signal })` (pure, testable) walks a script:

| Step | Side | Source |
| --- | --- | --- |
| 1 | Caller | `fixtures/call-turn1_ghostline_8k.wav` "HELLO THIS IS SAM CALLING ABOUT MY APPOINTMENT ON FRIDAY GA" |
| 2 | Reply | "HI SAM THIS IS THE CLINIC. WHAT CAN I DO FOR YOU GA" |
| 3 | Caller | `call-turn2` "CAN I MOVE IT TO 3 PM? GA" |
| 4 | Reply | "YES 3 PM FRIDAY IS BOOKED GA" |
| 5 | Caller | `call-turn3` "GREAT THANK YOU. BYE SK" |
| 6 | Reply | "BYE SK" |

Caller audio goes through `api.playIncoming()`, which feeds the worklet and the speakers; no `getUserMedia` call is made. Replies use `api.send()`, so they are heard, shown as "You" turns and mute the receiver like real replies. In "I'll type the replies" mode the runner waits for the user to send a turn ending in GA or SK instead. An `AbortSignal` stops the run; Stop also calls `hangUp()`.

## Layout (VT-3, VT-5)

- The device is a rounded panel: display on top (font-size 2.2em, monospace, phosphor glow unless high contrast), lights row, keyboard grid.
- Keyboard: CSS grid `repeat(auto-fit, minmax(2.75rem, 1fr))`, buttons min 44 px, wraps on narrow screens. A "Numbers" toggle switches the grid between letters and figures, like a TTY's shift keys.
- Everything uses relative units; the e2e check loads `/tty` at 375×740 and asserts `scrollWidth <= 375`.

## Phone testing (VT-1)

`getUserMedia` needs HTTPS on a phone. `pnpm --filter @ghostline/web dev:https` runs Vite with `@vitejs/plugin-basic-ssl` (self-signed) on the LAN. The real VT-1.1 test is manual: the owner runs it and records CER in `docs/WORKLOG.md`.

## Testing

- `simulatedCall.test.ts`: script order, caller audio played without mic, replies sent, abort stops it, manual mode waits for GA.
- `overTheAir.test.ts` (VT-1.2 proxy): 3 turns each way at 48 kHz through room reverb (RT60 0.3 s), a speaker/mic band limit 300-3400 Hz and noise at 20 dB SNR; CER at most 2% per side. Labelled as a simulation.
- `TtyPage.test.tsx`: keys exist with names, the simulate button is present without mic support.
- Browser (`tools/e2e/checks.mjs`): `/tty` simulated call in headless Chrome shows all three caller turns and no microphone prompt; 375 px layout has no horizontal scroll.
