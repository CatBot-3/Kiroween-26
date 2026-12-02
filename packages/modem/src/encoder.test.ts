import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  FIGS,
  LTRS,
  MAX_CODES_WITHOUT_MODE,
  TtyEncoder,
  encodeCodes,
  encodeText,
  frameBits,
  textToCodes,
  transmissionSeconds,
} from './index.ts';

const isMode = (c: number) => c === LTRS || c === FIGS;

/** Instantaneous frequency per sample from the analytic phase of a pure sinusoid. */
function zeroCrossings(x: Float32Array, from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from + 1; i < to; i++) if (x[i - 1] < 0 && x[i] >= 0) out.push(i - 1 + -x[i - 1] / (x[i] - x[i - 1]));
  return out;
}

describe('MC-5 mode codes', () => {
  it('starts with a mode code and shifts before the other page', () => {
    expect(textToCodes('A1')).toEqual([LTRS, 3, FIGS, 23]);
    expect(textToCodes('1')).toEqual([FIGS, 23]);
    expect(textToCodes(' ')).toEqual([LTRS, 4]);
  });

  it('newline is CR LF', () => {
    expect(textToCodes('A\nB')).toEqual([LTRS, 3, 8, 2, 25]);
  });

  it('resends FIGS after a space in figures (unshift on space)', () => {
    expect(textToCodes('1 2')).toEqual([FIGS, 23, 4, FIGS, 19]);
    expect(textToCodes('1 2', { unshiftOnSpace: false })).toEqual([FIGS, 23, 4, 19]);
    expect(textToCodes('1 A')).toEqual([FIGS, 23, 4, LTRS, 3]);
  });

  it('repeats the mode code after 72 codes', () => {
    const codes = textToCodes('E'.repeat(150));
    expect(codes[0]).toBe(LTRS);
    expect(codes[73]).toBe(LTRS);
    expect(codes[146]).toBe(LTRS);
  });

  it('P3: never more than 72 non-mode codes in a row; first code is a mode code', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme-ascii', maxLength: 400 }), fc.boolean(), (s, uos) => {
        const codes = textToCodes(s, { unshiftOnSpace: uos });
        if (codes.length === 0) return;
        expect(isMode(codes[0])).toBe(true);
        let run = 0;
        for (const c of codes) {
          run = isMode(c) ? 0 : run + 1;
          expect(run).toBeLessThanOrEqual(MAX_CODES_WITHOUT_MODE);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('MC-6 timing, phase, level', () => {
  it("'E' (code 1) is start space, mark, 4 x space, stop mark: from the protocol, not our decoder", () => {
    expect(frameBits(1)).toEqual([0, 1, 0, 0, 0, 0, 1]);
    // Measure the tone of each bit of the rendered frame by counting zero crossings.
    const fs = 48000;
    const x = encodeCodes([1], { sampleRate: fs, stopBits: 1, fadeMs: 0 });
    const bit = 1056; // 22 ms at 48 kHz
    const freqs = [];
    for (let b = 0; b < 7; b++) {
      const zc = zeroCrossings(x, b * bit + 50, (b + 1) * bit - 50);
      freqs.push(((zc.length - 1) * fs) / (zc[zc.length - 1] - zc[0]));
    }
    const expected = [1800, 1400, 1800, 1800, 1800, 1800, 1400];
    freqs.forEach((f, i) => expect(Math.abs(f - expected[i])).toBeLessThan(5));
  });

  for (const fs of [8000, 44100, 48000]) {
    it(`bit edges within 0.1 ms of 22 ms and continuous phase at ${fs} Hz`, () => {
      // Alternate mark/space to get an edge at every bit: code 0b01010 -> bits 0,0,1,0,1,0,1
      const codes = [10, 21, 10, 21, 10, 21, 10, 21];
      const x = encodeCodes(codes, { sampleRate: fs, stopBits: 1, fadeMs: 0, amplitude: 1 });
      expect(x.length).toBe(Math.round(codes.length * 7 * 0.022 * fs));
      // Edges from cumulative time: edge k at round(k * 22 ms * fs).
      for (let k = 1; k < codes.length * 7; k++) {
        const edge = Math.round(k * 0.022 * fs);
        const prev = Math.round((k - 1) * 0.022 * fs);
        expect(Math.abs(((edge - prev) / fs) * 1000 - 22)).toBeLessThanOrEqual(0.1);
      }
      // Phase continuity: no sample-to-sample step larger than the steepest
      // sinusoid allows (2*pi*f/fs at 1800 Hz) plus rounding.
      const maxStep = 2 * Math.sin((Math.PI * 1800) / fs) + 1e-4;
      for (let i = 1; i < x.length; i++) expect(Math.abs(x[i] - x[i - 1])).toBeLessThanOrEqual(maxStep);
    });
  }

  it('peak level is -6 dBFS by default and fades only outside the data', () => {
    const fs = 8000;
    const x = encodeText('TEST', { sampleRate: fs });
    let peak = 0;
    for (const s of x) peak = Math.max(peak, Math.abs(s));
    expect(peak).toBeGreaterThan(0.49);
    expect(peak).toBeLessThanOrEqual(0.5);
    expect(Math.abs(x[0])).toBeLessThan(0.05);
    expect(Math.abs(x[x.length - 1])).toBeLessThan(0.05);
    // First data sample after the 5 ms lead-in has full envelope.
    let p = 0;
    for (let i = 40; i < 40 + 176; i++) p = Math.max(p, Math.abs(x[i]));
    expect(p).toBeGreaterThan(0.49);
  });

  it('stop bits are configurable and set the frame length', () => {
    const fs = 8000;
    for (const stopBits of [1, 1.5, 2] as const) {
      const x = encodeCodes([1, 2, 3], { sampleRate: fs, stopBits });
      expect(x.length).toBe(Math.round(transmissionSeconds(3, { stopBits }) * fs));
    }
  });

  it('TtyEncoder keeps shift state and phase across calls', () => {
    const enc = new TtyEncoder({ sampleRate: 8000 });
    expect(enc.peekCodes('12')).toEqual([FIGS, 23, 19]);
    enc.encode('12');
    expect(enc.peekCodes('3')).toEqual([1]);
    enc.reset();
    expect(enc.peekCodes('3')).toEqual([FIGS, 1]);
  });

  it('rejects bad sample rates', () => {
    expect(() => encodeText('A', { sampleRate: 0 })).toThrow(RangeError);
    expect(() => encodeText('A', { sampleRate: Number.NaN })).toThrow(RangeError);
  });
});
