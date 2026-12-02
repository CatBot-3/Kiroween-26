// VT-1.2: SIMULATED over-the-air proxy for the phone-to-laptop test (VT-1.1 is manual).
// Room reverb, a 300-3400 Hz speaker/microphone band and background noise at 20 dB SNR,
// at 48 kHz with no codec. It does not model a real phone speaker's distortion.
import { describe, expect, it } from 'vitest';
import { cer, decodeSamples, encodeText, eventsToText, normalizeForTty } from '@ghostline/modem';
import { simulateChannel } from '@ghostline/channel';

const FS = 48000;
const turns = {
  phone: ['HELLO IS ANYONE THERE GA', 'MY NAME IS ALEX. I NEED A RIDE AT 4:15 GA', 'THANKS SEE YOU THEN SK'],
  laptop: ['YES THIS IS THE FRONT DESK GA', 'OK A CAR WILL BE THERE AT 4:15 GA', 'BYE SK'],
};

describe('VT-1.2 over-the-air simulation (proxy, not the real VT-1.1 test)', () => {
  for (const [side, texts] of Object.entries(turns)) {
    it(`${side} -> other side: CER at most 2% over 3 turns`, () => {
      let errors = 0;
      let chars = 0;
      texts.forEach((t, i) => {
        const x = encodeText(t, { sampleRate: FS });
        const rx = simulateChannel(x, FS, { reverbRt60: 0.3, snrDb: 20, muLaw: false }, 100 + i);
        const r = cer(normalizeForTty(t).text, eventsToText(decodeSamples(rx, { sampleRate: FS })));
        errors += r.errors;
        chars += r.length;
      });
      expect(errors / chars).toBeLessThanOrEqual(0.02);
    });
  }
});
