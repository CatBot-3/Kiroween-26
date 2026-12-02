# Requirements: modem-core

Source brief: `docs/briefs/01-modem-core.md`. Requirement IDs MC-1 to MC-8 come from the brief; MC-9 onward cover items the brief lists under "In scope" without an ID.

## Introduction

`packages/modem` is a pure TypeScript library that turns text into US TTY audio (Baudot, 45.45 baud, 1400 Hz mark, 1800 Hz space) and turns TTY audio back into text. It works at any sample rate, in batch and in streaming mode, and has no DOM dependency so the same code runs in Node tests, an AudioWorklet and the browser. Every other GhostLine feature depends on it.

`packages/channel` (the phone-channel simulator) and `tools/eval` (the CER sweep) are built in this spec because MC-3 cannot be measured without them.

Out of scope: 50-baud international TTY, other V.18 modes, any UI, any network code.

## Glossary

- **Mark / space**: binary 1 at 1400 Hz / binary 0 at 1800 Hz.
- **Bit time (Tb)**: 22.00 ms.
- **Frame**: 1 start bit (space), 5 data bits LSB first, at least 1 stop bit (mark).
- **Mode code**: the LTRS (31) or FIGS (27) code.
- **TTY character set**: every character that appears in the US_TTY letters or figures page except NUL, BEL and the two shift codes, with `\n` standing for a line break.
- **CER**: (substitutions + deletions + insertions) / reference length, by edit distance.

## Requirements

### Requirement MC-1: Clean round trip

**User story:** As a developer, I want encoding then decoding to give back the input, so that I know the encoder and decoder agree.

1. WHEN any string over the TTY character set is encoded and the samples are decoded at 8000, 44100 or 48000 Hz, THE modem SHALL return exactly `normalizeForTty(s).text`, with 0 character errors.
2. THE round-trip test SHALL cover every character of both the letters and figures pages at each of the three sample rates.

### Requirement MC-2: Agreement with minimodem

**User story:** As a developer, I want our modem to agree with an independent implementation, so that a shared misreading of the protocol cannot pass unnoticed.

1. WHEN a committed minimodem golden fixture (`fixtures/*_minimodem_*.wav`) is decoded, THE decoder SHALL output its `.txt` with 0 errors.
2. WHEN minimodem (`--rx tdd`) decodes a WAV written by our encoder, THE output SHALL match the encoded text with 0 errors.
3. IF minimodem or its fixtures are not available, THEN THE test suite SHALL skip MC-2 checks with a message naming the missing tool, and SHALL NOT report them as passed.

### Requirement MC-3: Robustness through the phone channel

**User story:** As a judge, I want measured robustness numbers, so that I can tell the modem works beyond a clean loopback.

1. WHEN text is sent through the channel simulator (8 kHz, 300-3400 Hz band, G.711 mu-law, white noise) at 15 dB in-band SNR, THE decoder SHALL achieve CER at most 1% (target; confirmed or amended after the first sweep).
2. THE `pnpm eval:cer` command SHALL sweep SNR from -12 to 30 dB in 3 dB steps (amended from 0 to 30 dB) with 10 seeds per point for each channel condition and write `lab/cer.json`.
3. WHEN CER at 15 dB for any condition exceeds `lab/cer-baseline.json` by more than 0.5 percentage points, THE eval command SHALL exit with a non-zero code.
4. THE channel simulator SHALL be seeded, so the same seed and input always give the same output samples.

### Requirement MC-4: No characters from non-TTY audio

**User story:** As a user, I want silence, noise and speech to stay off the transcript, so that garbage letters do not appear.

1. WHEN the decoder receives 60 s of digital silence, THE decoder SHALL emit no character events.
2. WHEN the decoder receives 60 s of white noise or of a speech-like signal, THE decoder SHALL emit at most 1 character event per minute.
3. THE decoder SHALL only start a frame while the signal is classified as tone (tone purity at or above the configured threshold, starting value 0.6).

### Requirement MC-5: Mode-code spacing

**User story:** As a TTY user, I want shift codes repeated, so that one lost shift code does not garble the rest of a message.

1. THE encoder SHALL send a mode code as the first code of every transmission.
2. THE encoder SHALL never emit more than 72 non-mode codes in a row without a mode code.

### Requirement MC-6: Bit timing and phase

**User story:** As a TTY user, I want clean tones, so that real TTYs read our transmissions.

1. THE encoder SHALL produce bit durations within 0.1 ms of 22.0 ms at 8000, 44100 and 48000 Hz.
2. THE encoder SHALL use continuous-phase FSK: the phase SHALL NOT jump at bit edges.
3. THE encoder SHALL apply a 5 ms raised-cosine fade only at the start and end of a transmission, outside the data bits.
4. THE encoder output peak level SHALL be -6 dBFS (amplitude 0.5) by default.
5. THE number of stop bits SHALL be configurable as 1, 1.5 or 2.

### Requirement MC-7: Streaming latency

**User story:** As a user of the live page, I want characters as soon as they arrive.

1. WHEN audio is pushed to the decoder in blocks of 128 samples, THE decoder SHALL emit each character event no later than 50 ms after the end of that character's first stop bit, measured in stream time.

### Requirement MC-8: Runs everywhere

**User story:** As a developer, I want one modem for tests, the AudioWorklet and the browser.

1. THE `packages/modem` source SHALL NOT import or reference DOM or Node-only APIs.
2. THE decoder SHALL NOT allocate memory per sample in its processing loop.
3. THE package tests SHALL run under Node through Vitest, and the decoder SHALL accept 128-sample blocks as an AudioWorklet delivers them.

### Requirement MC-9: Character tables

1. THE letters and figures tables SHALL be generated from baudot.js `US_TTY` by a script, not typed by hand.
2. A test SHALL fail if the committed tables differ from baudot.js `US_TTY`.

### Requirement MC-10: Text normalization

1. `normalizeForTty(text)` SHALL return uppercase text containing only TTY-character-set characters.
2. THE function SHALL transliterate accented letters to their base letters and common typographic characters (curly quotes, dashes, ellipsis, tab) to TTY equivalents.
3. THE function SHALL map `\r\n` and lone `\r` to `\n`.
4. THE function SHALL report every dropped character, in input order.
5. THE function SHALL be idempotent.

### Requirement MC-11: Decoder events

1. WHEN a frame decodes to a printable code, THE decoder SHALL emit a `char` event with the character, raw 5-bit code, shift state, start time, end time and confidence in [0, 1].
2. WHEN a frame decodes to LTRS or FIGS, THE decoder SHALL change shift state and emit a `shift` event.
3. WHEN a frame's stop bit reads as space, THE decoder SHALL emit a `framing-error` event and no character.
4. THE decoder SHALL start in LTRS shift state.
5. THE decoder SHALL emit `signal` events (state silence / tone / voice, mark and space levels, time) at a configurable interval, default 20 ms, for the UI.
6. THE decoder SHALL resynchronize on every start bit and accept any stop period of at least 1 bit.
7. WHEN the decoder receives a space code (4) while in FIGS, THE decoder SHALL return to LTRS for the next code (unshift on space; added by amendment, decision 20). An option SHALL turn this off for senders known not to unshift.
8. THE encoder SHALL keep re-sending FIGS before a figure that follows a space, so both kinds of receiver read it correctly.

## Amendments

- 2026-12-02, MC-3.1: target confirmed by the first full sweep (`lab/cer-baseline.json`): CER 0.0% at 15 dB for the phone, ±1% offset and speech-overlay conditions. The 1% dropout condition is 3.6% at 15 dB; lost 20 ms frames destroy characters regardless of SNR, so MC-3.1 applies to the phone condition only. Decision rows 10 and 11.
- 2026-12-02, MC-2: not yet verified. minimodem is not installed on the development machine; the tests skip visibly (MC-2.3) and the CI job `minimodem-oracle` runs them on Linux. Decision row 13.
- 2026-12-02, MC-2 / MC-11.7-11.8 (decision 20): minimodem fixtures were made in a Linux container (WORKLOG row 11). MC-2.2 passed (minimodem decodes all 8 of our files). MC-2.1 failed: our decoder read 4 of 12 minimodem files correctly, garbling letters after figures and a space (`APT 4B. THE HEAT` read as `APT 4B. 5#3 #3-5`). Cause: minimodem enables unshift-on-space by default (`baudot_usos = 1` in its `src/baudot.c`), so its encoder sends no LTRS after a space, and our decoder stayed in FIGS. The receiver now returns to LTRS after a space code (MC-11.7); the encoder half of decision 12 stays (MC-11.8). Known cost: a sender that does not unshift and sends `12 34` without repeating FIGS now decodes as `12 ER`; the repair layer handles that case (llm-bridge amendment of the same date).
- 2026-12-02, MC-3.2 (review Item B): the sweep starts at -12 dB instead of 0 dB, so the chart shows where decoding fails instead of a flat 0% line, and uses 10 seeds per point instead of 3, so the dropout line is less noisy. `--quick` is unchanged (1 seed; 0, 15, 30 dB). The 15 dB gate is unchanged; `lab/cer-baseline.json` is regenerated with the new method so the gate compares like with like.
