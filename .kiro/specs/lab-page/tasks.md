# Tasks: lab-page

**Preconditions.** modem-core eval output committed in `lab/cer.json`.
**Scope.** `apps/web/src/lab/`. No change to the eval or the modem.

- [x] 1. `chartData.ts` with tests (series, ticks, generated summary)
  - _Requirements: LP-1, LP-2.1_
- [x] 2. `CerChart.tsx` (SVG, markers and dashes, legend, data table)
  - _Requirements: LP-1, LP-2_
- [x] 3. `SimPanel.tsx` (conditions, run, play, decoded text, CER)
  - _Requirements: LP-4_
- [x] 4. `Spectrogram.tsx` (analyser, guide lines, text readout, mic or playback)
  - _Requirements: LP-5_
- [x] 5. `LabPage.tsx` with explainers and the repair-eval table; component test
  - _Requirements: LP-2, LP-6_
- [x] 6. Browser check: chart visible under 2 s, simulator decodes
  - _Requirements: LP-3, LP-4_
