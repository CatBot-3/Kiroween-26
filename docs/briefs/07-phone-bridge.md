# Brief 07: phone-bridge (stretch, Could)

**Goal.** A real TTY dials a phone number; a server decodes the call audio, answers through the LLM bridge, and plays the reply as tones on the call. Shown in the demo video only.

## Notes

- Telephony provider media streams usually deliver 8 kHz G.711 mu-law, which carries TTY well. Compressed codecs do not.
- Judges cannot easily call in; the video is the evidence.
- Only start this after F1-F6 are done and tagged.

## Acceptance criteria (draft)

- PB-1 A 3-turn call from a TTY (or the virtual TTY over a real phone) completes with at most 5% CER.
- PB-2 Same safety rules as `llm-bridge`.

## Prompt for Kiro

> Create a Requirements-First feature spec named `phone-bridge` from the attached brief `docs/briefs/07-phone-bridge.md`, reusing `llm-bridge` server code. Keep the brief's IDs.
