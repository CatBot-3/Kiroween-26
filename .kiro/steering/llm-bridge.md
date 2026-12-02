---
inclusion: fileMatch
fileMatchPattern: ["apps/bridge/**", "apps/web/src/medium/**"]
---
# LLM bridge rules

## Output constraints (enforced in code, not only in the prompt)

- Uppercase, TTY character set only. Unsupported characters are transliterated or dropped by `normalizeForTty`, and the UI shows what was dropped.
- At most 140 characters per turn (about 22 s of tones at 6.5 characters per second). Every turn ends with ` GA`.
- Transmission starts while tokens stream; the encoder queue paces output.

## Input repair

- The model always receives the raw decoded text, per-character confidence, and the alternate-shift reading of low-confidence spans. Baudot has no error correction; a missed LTRS/FIGS shift turns letters into figures in a fixed, invertible way.
- The UI always shows raw text next to the repaired text. Never hide the raw text.

## Safety (non-negotiable)

- First AI turn discloses: `THIS IS AN AI ASSISTANT NOT A PERSON OR A RELAY GA`.
- Emergency intent (including garbled spellings) stops the conversation with: `IF THIS IS AN EMERGENCY HANG UP AND CALL 911 ON YOUR TTY SK`. Covered by a property test with a fixed phrase list.
- Self-harm intent: give crisis resources. Verify the current TTY access instructions for 988 before shipping and record the source in `docs/DECISIONS.md`.
- No medical, legal or financial advice beyond general information.

## Privacy and cost

- Decoded text goes to the LLM only in Medium mode, behind a visible banner. Audio never leaves the browser.
- The proxy rate-limits per IP, caps tokens, does not log conversation content, and has a kill switch env var (`MEDIUM_ENABLED=false`).
- Prompts are versioned files in `apps/bridge/prompts/`. Change them through the spec, not ad hoc.
- Provider adapters live in `apps/bridge/src/providers/`. Keys are read only from the server environment (`apps/bridge/.env` or real env vars) and never sent to the browser; error messages name variables, never values.
