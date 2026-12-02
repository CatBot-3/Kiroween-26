# Requirements: virtual-tty

Source brief: `docs/briefs/04-virtual-tty.md`. IDs VT-1 to VT-3 come from the brief; VT-4 onward cover in-scope items without an ID. Reuses the `live-audio` line engine and components.

## Introduction

The `/tty` route looks and behaves like a physical TTY so anyone can try GhostLine without hardware: open it on a phone, hold the phone near a laptop running `/live`, and the two talk in tones through the air. A scripted "Simulate incoming call" lets judges see and hear a TTY call with no microphone.

Out of scope: hardware TTY support, phone lines.

## Requirements

### Requirement VT-1: Phone to laptop over the air

1. WHEN a phone running `/tty` and a laptop running `/live` hold a 3-turn conversation in a quiet room, THE character error rate of each side's received text SHALL be at most 2%.
2. THE repository SHALL include a simulated over-the-air test (room reverb, background noise, speaker band limits) as a proxy for VT-1.1, clearly labelled as a simulation.

### Requirement VT-2: Simulated call without a microphone

1. WHEN the user presses "Simulate incoming call", THE page SHALL play a scripted 3-turn TTY call from committed fixtures, decode it on screen and play the replies as tones, without asking for microphone permission.
2. THE user SHALL be able to stop the simulated call at any time.

### Requirement VT-3: Small screens

1. THE page SHALL be usable on a 375 px wide screen with no horizontal scrolling, with touch targets at least 44 px.

### Requirement VT-4: TTY behaviour

1. WHILE the TTY is on, EACH key typed (on-screen or physical keyboard) SHALL be sent immediately as tones, like a real TTY.
2. Incoming characters SHALL appear on a one-line scrolling display; the full call SHALL also be readable as a scrollback ("paper") for screen readers and later reading.
3. THE page SHALL have a power control that starts and stops listening, and status lights for power, incoming tones, voice/noise, sending and receive muted, each with a text label.
4. Keys SHALL include letters, digits, space, the TTY punctuation, and one-press `GA` and `SK`.

### Requirement VT-5: Display options

1. THE display text SHALL be large (at least 2× body text) and follow the app's high-contrast and text-size settings.

## Amendments

None yet.
