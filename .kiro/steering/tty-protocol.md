---
inclusion: fileMatch
fileMatchPattern: ["packages/modem/**", "packages/channel/**", "tools/fixtures/**", "tools/eval/**"]
---
# TTY protocol rules (US Baudot, 45.45 baud)

| Parameter | Value |
| --- | --- |
| Mark (binary 1) | 1400 Hz, tolerance ±1% |
| Space (binary 0) | 1800 Hz, tolerance ±1% |
| Bit | 22.00 ms, tolerance ±0.40 ms |
| Frame | 1 start bit (space), 5 data bits LSB first, stop bit(s) as mark |
| Idle | Silence. No carrier, no handshake, no error correction |
| Duplex | Half. Users take turns and type GA |

## Rules and the reason for each

- **Receiver accepts any stop period of at least 1 bit.** Sources disagree (1, 1.5 or 2 stop bits). Being liberal on receive costs nothing.
- **Transmitter stop bits are a config value,** set from the day-1 minimodem cross-test. Current value: **2** (`DEFAULT_STOP_BITS`), default pending owner (decision 8). It matches minimodem's tdd mode; the cross-test has not run yet because minimodem is not installed on the dev machine.
- **Resynchronize on every start bit.** This is why ±0.4 ms timing error never accumulates.
- **Initial shift state is LTRS.** Keep the raw 5-bit code on every character event, because the LLM repair layer needs the alternate shift reading.
- **The receiver unshifts on space:** a space code received in FIGS puts the decoder back in LTRS (decision 20). minimodem's default (`baudot_usos = 1`) and many TTYs send no LTRS after a space; without this, every word after a number was garbled (MC-2.1 failed 8 of 12 minimodem files). The cost: a sender that does not unshift and sends `12 34` with one FIGS decodes as `12 ER`; the repair layer reads those letters on the figures page.
- **The transmitter resends FIGS after a space** before the next figure, so receivers of both kinds read it (decision 12, encoder half).
- **Transmitter sends the mode code before any shift and at least every 72 characters,** because one lost shift code garbles everything after it.
- **Never decode during transmit** (plus a 200 ms tail). Our own speaker would be decoded as input.
- **Speech must not become letters.** A frame may only start when tone purity (energy in the two tone bins over band energy) is above threshold.
- **Character tables come from baudot.js `US_TTY`** and are verified against minimodem (MC-2.1 and MC-2.2 pass on the committed fixtures). Never hand-type them.

## Thresholds (starting points; update this file when tuned)

- Detector window 5 ms, hop 1 ms (the correlators run per sample; the noise floor updates per hop).
- Silence: tone energy below noise floor + 10 dB. The floor is the running minimum over 2 s of the **residual** energy (band energy minus the two tone bins), not of band energy: a TTY message has no gaps (stop bits are mark), so a band-energy floor rises to the tone itself after 2 s. Absolute floor 1e-9 per sample.
- Tone purity threshold 0.6, checked on the start bit's middle half and on the frame's mean purity, **not** on the first 3 ms of space: purity dips to about 0.5 inside every mark-to-space transition, and checking it there lost sync at 15 dB (modem-core task 6, CER 3% -> 0%).
- Start bit: 3 ms of negative soft value outside silence.
- Bit decision: mean soft value over the middle half of each bit.
