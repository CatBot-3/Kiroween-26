# Brief 06: lab-page

**Goal.** Show judges, at a glance, that the modem is measured, not just demoed.

## In scope

- `/lab` route with: the CER vs SNR chart from `lab/cer.json` (one line per channel condition); a channel-simulator panel where you pick conditions and hear the degraded audio; a live spectrogram with the 1400 and 1800 Hz bins marked.
- Three short explainers: how a tone is detected, how a frame is found, why speech is rejected.

## Acceptance criteria (draft)

- LP-1 The chart is generated from the committed eval output, never hand-entered numbers.
- LP-2 Every chart has a text summary for screen readers.
- LP-3 The page loads in under 2 s on a laptop.

## Prompt for Kiro

> Create a Requirements-First feature spec named `lab-page` from the attached brief `docs/briefs/06-lab-page.md`. Keep the brief's IDs (LP-1 ... LP-3).
