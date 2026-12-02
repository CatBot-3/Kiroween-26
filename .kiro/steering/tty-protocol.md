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
- **Transmitter stop bits are a config value,** set from the day-1 minimodem cross-test. Record the chosen value here when decided.
- **Resynchronize on every start bit.** This is why ±0.4 ms timing error never accumulates.
- **Initial shift state is LTRS.** Keep the raw 5-bit code on every character event, because the LLM repair layer needs the alternate shift reading.
- **Transmitter sends the mode code before any shift and at least every 72 characters,** because one lost shift code garbles everything after it.
- **Never decode during transmit** (plus a 200 ms tail). Our own speaker would be decoded as input.
- **Speech must not become letters.** A frame may only start when tone purity (energy in the two tone bins over band energy) is above threshold.
- **Character tables come from baudot.js `US_TTY`** and are verified against minimodem. Never hand-type them.

## Thresholds (starting points; update this file when tuned)

- Detector window 5 ms, hop 1 ms.
- Silence: tone energy below noise floor + 10 dB (floor = running minimum over 2 s).
- Tone purity threshold 0.6.
- Bit decision: mean soft value over the middle half of each bit.
