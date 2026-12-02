#!/usr/bin/env bash
# Golden fixtures from minimodem, the external test oracle (modem-core MC-2).
# minimodem is GPL: it is only run as a program here, never linked or copied.
# Requires Linux, WSL or CI with: minimodem, node >= 24.
#
#   fixtures/<name>_minimodem_<8k|48k>.wav   minimodem --tx tdd output
#   fixtures/<name>_minimodem_<8k|48k>.txt   the text sent
#   fixtures/<name>_ghostline_<8k|48k>.minimodem-rx.txt
#       what minimodem --rx tdd decodes from our encoder's WAV (MC-2.2)
set -euo pipefail
cd "$(dirname "$0")/../.."

command -v minimodem >/dev/null || { echo "minimodem not found (apt install minimodem)"; exit 1; }
mkdir -p fixtures

# Our encoder's fixtures first, so the cross-check below has input.
node tools/fixtures/make-ghostline.ts

for pair in 8000:8k 48000:48k; do
  rate=${pair%%:*}; tag=${pair##*:}
  while IFS='|' read -r name text; do
    [[ -z "$name" || "$name" == \#* ]] && continue
    text=${text//\\n/$'\n'}
    out="fixtures/${name}_minimodem_${tag}"
    printf '%s' "$text" | minimodem --tx tdd --samplerate "$rate" -f "$out.wav"
    printf '%s' "$text" > "$out.txt"
  done < tools/fixtures/texts.txt
done

# MC-2.2: minimodem decodes our encoder output.
for wav in fixtures/*_ghostline_8k.wav fixtures/*_ghostline_48k.wav; do
  [[ -e "$wav" ]] || continue
  minimodem --rx tdd --quiet -f "$wav" > "${wav%.wav}.minimodem-rx.txt" || true
done
echo "done: $(ls fixtures | wc -l) files in fixtures/"
