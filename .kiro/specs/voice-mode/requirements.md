# Requirements: voice-mode

Source brief: `docs/briefs/08-voice-mode.md`. IDs VM-1 to VM-5 come from the brief; VM-6 onward cover in-scope items without an ID. Reuses the `live-audio` line engine and components and the `virtual-tty` scripted call. Scope change recorded as decision 19.

## Introduction

A hearing person answers a TTY call on `/live` with the phone on speaker next to the computer. Instead of reading and typing, they can listen and talk: GhostLine reads the caller's text aloud and turns their speech into TTY tones. Typing and reading keep working at all times.

Out of scope: languages other than US English, voice on the TTY user's side, phone-line voice, server-side speech services. GhostLine is not a relay service.

## Requirements

### Requirement VM-1: Read the caller's text aloud

1. WHEN read-aloud is on AND the caller has sent text AND no new character has arrived for 1.0 s, THE page SHALL speak the text received since the last spoken phrase.
2. THE spoken text SHALL be lowercased and SHALL expand TTY abbreviations to words: GA "go ahead", SK "end of call", Q and QQ "question", PLS "please", THX and TNX "thanks", U "you", UR "your", R "are", OIC "oh I see", HD "hold", NBR "number", MSG "message", TMW "tomorrow", CUL "see you later". Runs of X used as corrections (`XX`, `XXX`) SHALL be spoken as "correction".
3. THE page SHALL use only a voice the browser marks as local (`localService`). IF no local English voice exists, read-aloud SHALL be unavailable and THE page SHALL say why.
4. WHILE our tones are being sent, THE page SHALL NOT start reading aloud; pending text SHALL be read after the burst ends.
5. WHEN the user sends a reply, THE page SHALL stop any reading in progress, so speech never plays over our tones.

### Requirement VM-2: Talk to reply

1. WHEN the user turns Talk on, THE page SHALL recognise US English speech and append each final result to the reply draft, which stays editable.
2. WHEN a final result ends with "go ahead" (any case, trailing punctuation ignored) AND auto-send is on, THE page SHALL send the draft with ` GA` appended and clear it. "stop keying" or "end the call" SHALL do the same with ` SK`.
3. Spoken "question mark", "period" and "comma" SHALL become `?`, `.` and `,`.
4. THE interim (not yet final) result SHALL be shown next to the draft and SHALL NOT be sent.
5. Auto-send SHALL be on by default and can be turned off; with it off, "go ahead" becomes ` GA` in the draft and nothing is sent until the user presses Send.

### Requirement VM-3: No feedback loops

1. Speech recognition SHALL be paused WHILE our tones are being sent (including the receive-mute tail), WHILE the receiver reports TTY tones, WHILE received text is waiting to be read aloud (read-aloud on), AND WHILE text is being read aloud.
2. Speech recognition SHALL resume no sooner than 400 ms after the last pause reason ends.
3. THE pause reason SHALL be shown as text ("Paused: sending", "Paused: caller is typing", "Paused: reading aloud").

### Requirement VM-4: Privacy

1. IF the browser can recognise speech on the device (`SpeechRecognition.available` with `processLocally`), THE page SHALL use on-device recognition. IF the language pack can be downloaded, THE page SHALL offer a button that installs it.
2. IF only the browser's own speech service is available, Talk SHALL stay off until the user presses a button whose label says that their voice is sent to the browser's speech service. Consent SHALL last for the page visit only.
3. IF the browser has no speech recognition, THE page SHALL say that voice replies need Chrome or Safari, and typing SHALL keep working.
4. GhostLine SHALL NOT send audio or text to any GhostLine server for voice mode.

### Requirement VM-5: Accessibility

1. Read-aloud, Talk and auto-send SHALL be toggle buttons with `aria-pressed` and text labels, usable from the keyboard.
2. WHILE text is being read aloud, THE page SHALL show "Reading aloud" and the phrase; WHILE recognition is active, THE page SHALL show "Listening for your voice" and the interim text. State changes SHALL be announced in a polite live region.

### Requirement VM-6: Practice call

1. `/live` SHALL offer "Practice call", which plays the `virtual-tty` scripted caller (VT-2) into the decoder and speakers without asking for the TTY microphone, and waits for the user's reply ending in GA or SK after each caller turn.
2. THE user SHALL be able to stop the practice call at any time.

## Amendments

None yet.
