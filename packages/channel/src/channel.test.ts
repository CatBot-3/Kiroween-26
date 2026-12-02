import { describe, expect, it } from 'vitest';
import { encodeText } from '@ghostline/modem';
import {
  activePower,
  addNoise,
  bandLimit,
  mulberry32,
  muLaw,
  muLawDecodeSample,
  muLawEncodeSample,
  simulateChannel,
  speechLike,
} from './index.ts';

describe('channel simulator', () => {
  it('MC-3.4: same seed gives identical output, different seed differs', () => {
    const x = encodeText('DETERMINISM', { sampleRate: 8000 });
    const cfg = { snrDb: 10, dropout: 0.05, speechDb: -10, reverbRt60: 0.2 };
    const a = simulateChannel(x, 8000, cfg, 7);
    const b = simulateChannel(x, 8000, cfg, 7);
    const c = simulateChannel(x, 8000, cfg, 8);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(a)).not.toEqual(Array.from(c));
  });

  it('G.711 mu-law matches known code points', () => {
    expect(muLawEncodeSample(0)).toBe(0xff);
    expect(muLawDecodeSample(0xff)).toBe(0);
    expect(muLawEncodeSample(32767)).toBe(0x80);
    expect(muLawEncodeSample(-32768)).toBe(0x00);
    expect(muLawDecodeSample(0x80)).toBe(32124);
    expect(muLawDecodeSample(0x00)).toBe(-32124);
    // Round trip error is within one quantization step for every code.
    for (let c = 0; c < 256; c++) {
      const v = muLawDecodeSample(c);
      expect(muLawDecodeSample(muLawEncodeSample(v))).toBe(v);
    }
  });

  it('mu-law keeps a -6 dBFS tone at about 38 dB SQNR', () => {
    const x = encodeText('TONE', { sampleRate: 8000 });
    const y = muLaw(x);
    let s = 0, e = 0;
    for (let i = 0; i < x.length; i++) {
      s += x[i] ** 2;
      e += (x[i] - y[i]) ** 2;
    }
    expect(10 * Math.log10(s / e)).toBeGreaterThan(33);
  });

  it('addNoise hits the requested in-band SNR within 0.5 dB', () => {
    const fs = 8000;
    const x = bandLimit(encodeText('NOISE LEVEL CHECK '.repeat(4), { sampleRate: fs }), fs);
    const y = addNoise(x, fs, 12, mulberry32(1));
    const n = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) n[i] = y[i] - x[i];
    const snr = 10 * Math.log10(activePower(x, fs) / activePower(n, fs));
    expect(Math.abs(snr - 12)).toBeLessThan(0.5);
  });

  it('speechLike is bounded and not silent', () => {
    const s = speechLike(2, 8000, mulberry32(3));
    let peak = 0;
    for (const v of s) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeCloseTo(0.5, 5);
    expect(activePower(s, 8000)).toBeGreaterThan(1e-4);
  });
});
