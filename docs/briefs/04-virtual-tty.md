# Brief 04: virtual-tty

**Goal.** A page that looks and behaves like a physical TTY, so anyone can try GhostLine without hardware: open it on a phone, hold the phone near the laptop, and the two talk in tones through the air.

## In scope

- `/tty` route styled as a TTY: one-line scrolling display, keyboard, power and status lights. Works on a phone.
- Each keystroke is sent immediately as tones, like a real TTY; incoming tones show on the display.
- "Simulate incoming call": plays a scripted TTY conversation from fixtures, for the demo and for judges.
- High-contrast option; large display text.

## Out of scope

Hardware TTY support, phone lines.

## Acceptance criteria (draft)

- VT-1 A phone running `/tty` and a laptop running `/live` complete a 3-turn conversation with at most 2% CER in a quiet room.
- VT-2 "Simulate incoming call" works with no microphone permission.
- VT-3 The page is usable on a 375 px wide screen.

## Prompt for Kiro

> Create a Requirements-First feature spec named `virtual-tty` from the attached brief `docs/briefs/04-virtual-tty.md`. Reuse the `live-audio` components where possible. Keep the brief's IDs (VT-1 ... VT-3).
