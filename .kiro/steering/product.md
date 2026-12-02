---
inclusion: always
---
# Product: GhostLine

GhostLine is a browser TTY: it decodes and sends US TTY (Baudot, 45.45 baud) tones with no hardware, and its "Medium" mode lets an LLM hold one side of a TTY conversation. Kiroween 2026 entry, Resurrection category.

## Who it is for (in priority order)

1. A hearing person or small organization without a TTY that receives a TTY call or a TTY voicemail.
2. A TTY user who wants an assistant reachable from the device they already own. Existing phone assistants are voice-only.
3. An organization whose TTY line rings when nobody who knows TTY is around.

Large call centers and iPhone users on supporting carriers already have options. We serve everyone else.

## MVP, in build order

- F1 modem core library
- F2 decode a recording (file in, transcript out)
- F3 live decode from the microphone
- F4 transmit typed text as tones
- F5 virtual TTY device page, so anyone can try it without hardware
- F6 LLM bridge ("Medium" mode)

Should: F7 lab page (CER chart, channel simulator), F8 accessibility and theme polish. Could: F9 phone-line bridge, F10 RTTY mode.

## Non-goals

- Not a relay service, not FCC-certified, never marketed as either.
- Not for emergencies. The AI tells callers to hang up and dial 911 on their TTY.
- No speech-to-text relay. Only US 45.45-baud Baudot.

## Why these choices matter

- Users include Deaf and DeafBlind people, so every audio event needs a visual equivalent and every control needs a screen-reader label.
- Judges score five criteria equally: Potential Impact, Technological Implementation, Design, Innovation, Presentation. Robustness numbers (CER) and an honest Kiro story carry Implementation; the LLM bridge carries Innovation.
- Prior art exists for decoding. Our claims are about the product layer: zero-install, recordings, measured robustness, LLM bridge.

Full rationale lives in `docs/DEVELOPMENT.md`. Read it on demand; it is deliberately not included here so it does not fill every session.
