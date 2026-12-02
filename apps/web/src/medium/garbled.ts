import { encodeCodes, textToCodes, FIGS, LTRS } from '@ghostline/modem';
import { simulateChannel } from '@ghostline/channel';

export interface SimCaller {
  id: string;
  label: string;
  /** What the caller meant to type. */
  intended: string;
  /** What went wrong on the line, in words. */
  damage: string;
  render(): { samples: Float32Array; sampleRate: number };
}

const RATE = 8000;

function render(codes: number[], snrDb: number, seed: number) {
  const clean = encodeCodes(codes, { sampleRate: RATE });
  return { samples: simulateChannel(clean, RATE, { snrDb }, seed), sampleRate: RATE };
}

/** Remove the n-th shift code (a lost LTRS or FIGS). */
function dropShift(codes: number[], n: number): number[] {
  const idx = codes.map((c, i) => (c === LTRS || c === FIGS ? i : -1)).filter((i) => i >= 0);
  return codes.filter((_, i) => i !== idx[n]);
}

/** Demo callers for Medium mode: real encoder output with real Baudot damage, through a noisy phone line. */
export const SIM_CALLERS: SimCaller[] = [
  {
    id: 'lost-shift',
    label: 'Simulate a garbled caller',
    intended: 'HI PLEASE CALL ME BACK AT 555-0142 GA',
    damage: 'The FIGS code before the phone number was lost, so the digits arrive as letters. Phone line at 14 dB SNR.',
    render() {
      return render(dropShift(textToCodes(this.intended), 1), 14, 11);
    },
  },
  {
    id: 'emergency',
    label: 'Simulate an emergency call',
    intended: 'MY HUSBAND HAS CHEST PAIN GA',
    damage: 'One bit flipped: PAIN arrives as PUIN. Phone line at 18 dB SNR.',
    render() {
      const codes = textToCodes(this.intended);
      // 'A' in PAIN is code 3; flipping bit 2 gives 7 ('U').
      const at = codes.lastIndexOf(3, codes.length - 4);
      codes[at] = 7;
      return render(codes, 18, 12);
    },
  },
];
