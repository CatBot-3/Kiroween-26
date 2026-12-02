# Requirements: lab-page

Source brief: `docs/briefs/06-lab-page.md`. IDs LP-1 to LP-3 come from the brief; LP-4 onward cover in-scope items without an ID.

## Introduction

The `/lab` route shows judges, at a glance, that the modem is measured and not only demoed: the CER vs SNR chart from the committed eval, a channel simulator to hear and decode degraded audio, a live spectrogram with the two tone frequencies marked, and three short explainers.

## Requirements

### Requirement LP-1: Chart from data

1. THE CER chart SHALL be generated from the committed `lab/cer.json`, one line per channel condition; no number on the page SHALL be typed by hand.
3. THE chart SHALL cover the SNR range where decoding fails as well as where it works (-12 to 30 dB, amendment).
4. THE text summary SHALL say, from the data, that errors on the dropout line come from lost audio and barely depend on SNR.
5. THE caption SHALL say the channel is simulated and that the decoder and encoder are cross-checked against minimodem (MC-2).
2. THE page SHALL show when and from which commit the data was generated.

### Requirement LP-2: Accessible charts

1. EVERY chart SHALL have a text summary for screen readers and a data table available to everyone.
2. Lines SHALL differ by marker shape and dash pattern as well as colour.

### Requirement LP-3: Speed

1. THE page SHALL load in under 2 s on a laptop (chart visible).

### Requirement LP-4: Channel simulator

1. THE user SHALL be able to type text, pick channel conditions (SNR, phone band and G.711, tone/timing offset, dropouts, speech overlay, room reverb), hear the degraded audio and see what the decoder reads from it, with its CER.

### Requirement LP-5: Spectrogram

1. THE page SHALL show a scrolling spectrogram of the microphone or of the simulator's playback, with the 1400 Hz and 1800 Hz bins marked and labelled.
2. THE spectrogram SHALL have a text description and SHALL NOT be the only way to read any result.

### Requirement LP-6: Explainers

1. THE page SHALL have three short explainers: how a tone is detected, how a frame is found, why speech is rejected, consistent with the implementation.

## Amendments

- 2026-12-02 (review Item B): LP-1.3 to LP-1.5 added. Before this, every condition but dropouts was 0% from 3 to 30 dB, so the chart was a flat line, and the dropout line jumped between 3% and 7.5% because it averaged 3 seeds. The eval now sweeps -12 to 30 dB with 10 seeds (modem-core MC-3.2 amendment). The minimodem sentence was added only after MC-2.1 and MC-2.2 passed (modem-core task 14).
