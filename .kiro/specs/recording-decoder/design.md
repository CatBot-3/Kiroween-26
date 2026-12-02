# Design: recording-decoder

## Overview

```text
apps/web/
  index.html, vite.config.ts, package.json, tsconfig.json
  src/main.tsx                 mounts <App/>
  src/app/App.tsx              shell: skip link, header nav, settings, <main>, disclaimer footer
  src/app/router.tsx           tiny pushState router (no dependency), <Link>, usePath()
  src/app/settings.tsx         theme (phosphor | high-contrast) and text size (S/M/L), localStorage
  src/app/styles.css           themes as CSS custom properties; focus rings; reduced motion
  src/app/samples.ts           sample fixtures imported with Vite `?url` / `?raw`
  src/decode/DecodePage.tsx    route /decode
  src/decode/audioFile.ts      File/URL -> mono Float32Array via OfflineAudioContext (16 kHz)
  src/decode/decode.worker.ts  runs TtyDecoder in 1 s chunks, posts progress and events
  src/decode/runDecode.ts      main-thread wrapper around the worker (and a sync fallback for tests)
  src/decode/transcript.ts     pure: events -> lines; raw and clean text
  src/decode/Transcript.tsx    transcript list, raw/clean toggle, copy, download
```

## Audio path (RD-1, RD-4, RD-6)

1. `File.arrayBuffer()` (or `fetch(sampleUrl)` for samples, which are same-origin static assets).
2. `new OfflineAudioContext(1, 1, 16000).decodeAudioData(buf)`. The browser decodes the container and resamples to the context rate. 16 kHz keeps the 1400/1800 Hz tones far below Nyquist and makes decoding about three times cheaper than 48 kHz. Channels are averaged to mono.
3. Samples are transferred (zero-copy) to `decode.worker.ts`, which pushes 1 s chunks into a `TtyDecoder` with signal events off, posts `{ type: 'progress', fraction }` after each chunk and `{ type: 'done', events }` at the end.
4. No network request is made with user audio. The only fetches are the sample buttons loading bundled fixtures.

Budget: the decoder processes several million samples per second in Node (eval measurement); 5 minutes at 16 kHz is 4.8 M samples. A Vitest benchmark checks the decoder alone on 5 minutes of TTY audio at 16 kHz stays under 5 s.

## Transcript model (RD-2, RD-7)

```ts
interface TChar { ch: string; code: number; shift: Shift; t0: number; confidence: number; low: boolean; alt: string }
type TItem = { kind: 'char'; c: TChar } | { kind: 'shift'; shift: Shift; t0: number } | { kind: 'error'; t0: number };
interface TLine { t0: number; items: TItem[] }
interface Transcript { lines: TLine[]; charCount: number; lowCount: number; errorCount: number }

buildTranscript(events, { lowConfidence = 0.5, gapSeconds = 2 }): Transcript
transcriptText(t, 'clean' | 'raw'): string
formatTime(seconds): 'm:ss'
```

- A new line starts after CR or LF (CR LF counts once) and before a character that follows the previous one by more than `gapSeconds`.
- Clean text joins lines with `\n`, drops NUL/BEL, shifts and errors; for a single-transmission fixture it equals `eventsToText` and therefore the fixture `.txt` (RD-2).
- Raw text prefixes each line with its time and shows `[LTRS]`, `[FIGS]`, `[?]`.

## UI (RD-3, RD-5, RD-8)

- Drop zone: a `<label>` wrapping a visually hidden `<input type="file" accept=".wav,.mp3,.m4a,.webm,audio/*">`, styled as a large button; also a drop target. Text under it: "Your file is decoded on this device. It is never uploaded."
- Sample buttons: "Hello (clean)", "Voicemail over a phone line", "Numbers and punctuation", "Recording with no TTY tones".
- Status region: `<p role="status" aria-live="polite">` with the current state; a `<progress>` with `aria-label="Decoding progress"` while decoding.
- Empty state: heading "No TTY tones found in this file." and hint "Check that it is a recording of a TTY call. TTY tones sound like fast, even chirps. Voice-only recordings have no TTY text."
- Transcript: `<ol aria-label="Transcript">`, one `<li>` per line: `<time>` with `m:ss`, then characters. Low-confidence characters are `<mark class="low">` with underline and a visually hidden "(uncertain)" label; shift marks are small bordered tags with text `LTRS`/`FIGS`. Summary line: "N characters, M uncertain, K framing errors".
- Toolbar: raw/clean toggle as two radio buttons in a `fieldset`; Copy (Clipboard API, status message on success/failure); Download `.txt` (Blob URL created on click, revoked after).

## Shell

- Router: `usePath()` subscribes to `popstate`; `<Link>` calls `history.pushState` and dispatches a `popstate`-like event. Unknown paths show a "Page not found" page with links. For static hosts, `public/404.html` is not needed in dev; deployment notes say to configure SPA fallback.
- Settings stored under `ghostline.settings` in `localStorage`; applied as `data-theme` and `data-size` on `<html>`. Body text 18 px / 22 px / 28 px.
- Themes: phosphor (green #9dffb0 on #050b07, contrast > 15:1) and high-contrast (white on black, yellow focus). Focus ring: 3 px outline in `--focus`. `@media (prefers-reduced-motion: reduce)` disables transitions and the cursor blink.
- Footer on every page: "GhostLine is a prototype. It is not a relay service and not for emergencies. TTY users can call 911 directly."

## Testing

- `transcript.test.ts`: line splitting, raw/clean text, timestamps, low-confidence marking.
- `fixtures-transcript.test.ts`: every sample fixture through `decodeWav` -> `decodeSamples` -> `buildTranscript` -> clean text equals `.txt` (RD-2; the browser decoding step is the browser's).
- `speed.test.ts`: decoder on 5 minutes at 16 kHz under 5 s (RD-1).
- `DecodePage.test.tsx` (jsdom + Testing Library): empty state for a no-TTY file (RD-3), transcript rendered as a list with times (RD-5), raw/clean toggle, and no `fetch`/`XMLHttpRequest` while decoding a user file (RD-4). Audio decoding and the worker are replaced by injected functions, because jsdom has no Web Audio.
