# Requirements: recording-decoder

Source brief: `docs/briefs/02-recording-decoder.md`. IDs RD-1 to RD-5 come from the brief; RD-6 onward cover in-scope items without an ID. Depends on the `modem-core` public API, which this spec does not change.

## Introduction

The `/decode` route lets someone who received a TTY call recording or voicemail read it. The file is decoded in the browser and never uploaded. This is the first web feature, so this spec also creates the `apps/web` shell (routing, theme, text size, disclaimer) that later UI specs reuse.

Out of scope: live audio, transmit, LLM repair.

## Glossary

- **Low-confidence character**: a `char` event whose confidence is below 0.5.
- **Transcript line**: characters between line breaks (CR/LF) or separated by more than 2 s without characters.

## Requirements

### Requirement RD-1: Speed

**User story:** As a hearing person with a long voicemail, I want the text quickly.

1. WHEN a 5-minute recording is decoded on a typical laptop, THE page SHALL show the full transcript in under 5 s from the moment the audio is decoded by the browser.
2. WHILE a file is decoding, THE page SHALL show progress as a percentage, in a `progressbar` with an accessible name, and SHALL stay responsive (decoding runs off the main thread).

### Requirement RD-2: Correct transcripts

1. WHEN a sample fixture is decoded, THE clean transcript text SHALL equal the fixture's `.txt` exactly.

### Requirement RD-3: Empty state

1. IF a decoded file contains no TTY characters, THEN THE page SHALL show "No TTY tones found in this file." with a hint on what to check, instead of an empty transcript.
2. IF the browser cannot decode the file, THEN THE page SHALL say the format could not be read and list the supported formats.

### Requirement RD-4: Privacy

1. THE page SHALL decode user files entirely in the browser; no network request SHALL carry audio or transcript data.
2. THE page SHALL say so near the file picker.

### Requirement RD-5: Accessibility

1. Every control (file picker, sample buttons, raw/clean toggle, copy, download) SHALL be operable by keyboard, with a visible focus ring and an accessible name.
2. THE transcript SHALL be a list a screen reader can navigate line by line, each line with its timestamp in text.
3. Status changes (decoding, done, empty, error) SHALL be announced through a polite live region.
4. Low-confidence characters and shift marks SHALL be distinguishable without colour (underline and a text label available to screen readers).

### Requirement RD-6: Input

1. THE page SHALL accept WAV, MP3, M4A and WebM by drag-and-drop and by a file picker, and decode them with `decodeAudioData` on an `OfflineAudioContext`.
2. THE page SHALL offer "Try a sample" buttons that load committed fixtures, including one recording without TTY tones.

### Requirement RD-7: Transcript view

1. Each line SHALL show its start time as `m:ss`.
2. THE raw view SHALL show shift codes as `[LTRS]` / `[FIGS]` and framing errors as `[?]`; THE clean view SHALL show text only.
3. THE user SHALL be able to copy the transcript and download it as a `.txt` file (the view currently shown).

### Requirement RD-8: App shell

1. THE app SHALL have routes `/decode`, `/live`, `/tty`, `/medium`, `/lab` and a home page, reachable from a navigation landmark.
2. THE app SHALL offer a high-contrast theme and at least 3 text sizes (default body text 18 px), remembered between visits.
3. EVERY page SHALL show that GhostLine is not a relay service and not for emergencies.
4. THE app SHALL respect `prefers-reduced-motion` and use no flashing effects.
5. Opening any route URL directly on a static host (for example a shared link to `/tty`) SHALL load the app, not a host 404 page (added by amendment, review Item C).

## Amendments

- 2026-12-02, RD-8.5 added (review Item C): the app uses path routes (`history.pushState`), so static hosts need an SPA fallback to `index.html`. Added `public/_redirects` (Netlify) and `vercel.json` (Vercel).
