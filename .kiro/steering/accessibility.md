---
inclusion: fileMatch
fileMatchPattern: ["apps/web/**"]
---
# Accessibility and design rules

Our users include Deaf, hard-of-hearing, DeafBlind and older people. These rules are product requirements, not polish.

- WCAG 2.2 AA contrast in every theme. The spooky phosphor theme has a high-contrast toggle.
- Everything works from the keyboard. Visible focus rings. No keyboard traps.
- Incoming text is announced through an ARIA live region (`polite`), so screen readers and braille displays get it.
- Every audio event has a visual equivalent: tone detected, voice detected, transmitting, receive muted.
- Text size control (at least 3 steps). Default body text 18 px.
- Respect `prefers-reduced-motion`; no flashing effects.
- Never rely on colour alone (use icons or words with colour).
- Error messages say what happened and what to do next ("No TTY tones found in this file. Check that it is a recording of a TTY call.").
