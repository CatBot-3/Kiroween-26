# Design: lab-page

```text
apps/web/src/lab/
  LabPage.tsx       route /lab (lazy-loaded)
  CerChart.tsx      SVG line chart, no chart library
  chartData.ts      pure: lab/cer.json -> series, axis ticks, text summary
  SimPanel.tsx      channel simulator: text, conditions, play, decode, CER
  Spectrogram.tsx   AnalyserNode -> canvas, 1400/1800 Hz guide lines
```

## Data (LP-1)

`LabPage` imports `../../../../lab/cer.json` and `lab/repair.json` as JSON modules, so the numbers come from the committed eval outputs at build time. `chartData.ts` turns `EvalResult` into series `{ id, label, points: [{ x: snrDb, y: cer% }] }`, and writes the summary, for example: "Character error rate against signal-to-noise ratio for 5 channel conditions, 0 to 30 dB. At 15 dB: Phone line 0.0%, ...; the worst is 1% lost 20 ms frames at 3.6%. Every condition except dropouts reaches 0% at 3 dB or above." The sentence is computed, not written. When a dropout condition exists, the summary adds its range above 0 dB and says the errors come from lost audio frames, so they barely change with SNR (LP-1.4). The caption states that the channel is simulated and that MC-2 cross-checks against minimodem pass (LP-1.5).

## Chart (LP-2)

- SVG with `role="img"`, `aria-labelledby` pointing to a title and the generated summary.
- Y axis: CER in %, scale chosen from the data maximum (rounded up to 5, 10, 25, 50 or 100). X axis: SNR in dB.
- Each series has its own colour from a palette that passes 3:1 against the background, a dash pattern and a marker (circle, square, triangle, diamond, cross); the legend shows all three.
- A `<details>` "Data table" with the full numbers (SNR rows x condition columns).
- High-contrast theme: series colours become white/yellow and the dash/marker differences carry the distinction.

## Simulator (LP-4)

Controls: text input (default a short TTY sentence), SNR slider 0-30 dB (or "no noise"), checkboxes for phone band + G.711, +1% tones / 22.4 ms bits, 1% dropouts, speech overlay at -10 dB, room reverb. "Run" encodes at 8 kHz, runs `simulateChannel` with a fixed seed shown on screen, decodes, and shows the decoded text and `cer()`. "Play" plays the degraded 8 kHz audio through an `AudioContext` and feeds the spectrogram. Work runs on the main thread; a 10-second message takes well under 100 ms to simulate and decode.

## Spectrogram (LP-5)

`AnalyserNode` (fftSize 2048, smoothing 0) on a shared `AudioContext`; a `requestAnimationFrame` loop draws one column per frame from 0 to 3.5 kHz onto a scrolling canvas. Horizontal guide lines at 1400 Hz ("mark") and 1800 Hz ("space") with text labels. Sources: the simulator playback, or the microphone (processing off, same constraints as live-audio) after the user presses "Use microphone". With `prefers-reduced-motion`, the canvas still updates (it is data, not decoration) but slower (10 columns/s). The canvas has `role="img"` and a label; a line under it says the strongest frequency in words every second ("strongest: 1400 Hz, mark").

## Explainers (LP-6)

Three short sections, written from the decoder as built (modem-core design): quadrature correlators over a 5 ms window; start-bit search and middle-half bit sampling with resync on every start bit; tone purity >= 0.6 checked on the start bit and the frame, so speech, which spreads energy over many harmonics, never starts a frame.

## Testing

- `chartData.test.ts`: series built from the real `lab/cer.json`; summary contains every condition label and the 15 dB values from the file; axis maximum rounding.
- `LabPage.test.tsx` (jsdom): chart has an accessible name and summary; data table has one row per SNR; explainers present.
- Browser check: `/lab` chart visible in under 2 s from navigation (LP-3); simulator Run at 15 dB decodes the default text.
