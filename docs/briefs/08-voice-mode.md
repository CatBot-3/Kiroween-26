# Brief 08: voice-mode

**Goal.** A hearing person with a speaker and a microphone talks with a TTY user as easily as on a voice call: the caller's typed text is read aloud, and what the hearing person says is sent as TTY tones. This is the main story of GhostLine. The AI Medium mode stays as an optional extra.

Owner decision 2026-12-03 (decision 19): this replaces the earlier non-goal "No speech-to-text relay". GhostLine is still not a relay service and still not for emergencies.

## In scope

- On `/live`: read the caller's text aloud when they pause typing, with a local (on-device) voice only.
- On `/live`: "Talk" button. Speech is turned into text, shown and editable before it is sent. Saying "go ahead" at the end sends the reply with GA; "stop keying" sends it with SK.
- Speech recognition runs on the device when the browser can do that (Chrome `processLocally`). Otherwise it is off until the user agrees, on screen, that their browser's speech service may receive their voice.
- No feedback loops: the microphone for speech is paused while we send tones, while the caller's tones arrive, and while text is being read aloud. Reading aloud never plays over our own tones.
- A practice call on `/live` that uses the scripted caller from `/tty`, so anyone can try the voice flow without a TTY.

## Out of scope

Languages other than US English, speech on the TTY user's side (VCO), phone-line (Twilio) voice, any server-side speech service.

## Acceptance criteria (draft)

- VM-1 Caller text is read aloud after a pause of about 1 s, with TTY abbreviations spoken as words (GA as "go ahead").
- VM-2 A spoken reply ending in "go ahead" is sent as TTY text ending in GA with no key press.
- VM-3 Speech recognition is never active while tones are being sent or received, or while text is read aloud.
- VM-4 Voice never leaves the device without the user's explicit consent on screen.
- VM-5 Every voice state has a visible label and a screen-reader label; everything works from the keyboard.

## Prompt for Kiro

> Create a Requirements-First feature spec named `voice-mode` from the attached brief `docs/briefs/08-voice-mode.md`. Reuse the `live-audio` line engine and the `virtual-tty` simulated call. Keep the brief's IDs (VM-1 ... VM-5).
