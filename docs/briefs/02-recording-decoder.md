# Brief 02: recording-decoder

**Goal.** Drop in a recording of a TTY call or voicemail and read it as text.

**Why.** Messages recorded as tones are unreadable to their recipients today. It is also the most reliable slice: no real-time constraints, so it is the first thing a judge can try.

## In scope

- `/decode` route: drag and drop or file picker for WAV, MP3, M4A, WebM; decode in the browser with `decodeAudioData` on an `OfflineAudioContext`; no upload.
- Transcript view: timestamp per line, low-confidence characters highlighted, shift changes marked, raw/clean toggle, copy and download as `.txt`.
- "Try a sample" buttons that load committed fixtures.
- Progress for long files; a clear empty state when no TTY tones are found.

## Out of scope

Live audio, transmit, LLM repair (Medium mode can be applied later from the transcript).

## Acceptance criteria (draft)

- RD-1 A 5-minute recording decodes in under 5 s on a typical laptop.
- RD-2 The transcript of each sample fixture matches its `.txt` exactly.
- RD-3 A file with no TTY tones shows "No TTY tones found" and a hint, not an empty page.
- RD-4 The file never leaves the browser (no network request carries audio).
- RD-5 Fully keyboard operable; transcript is readable by a screen reader.

## Prompt for Kiro

> Create a Requirements-First feature spec named `recording-decoder` from the attached brief `docs/briefs/02-recording-decoder.md`. It depends on the `modem-core` spec's public API; do not change that API from this spec. Keep the brief's IDs (RD-1 ... RD-5) in the EARS requirements.
