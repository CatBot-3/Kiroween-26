import { describe, expect, it } from 'vitest';
import { decodeSamples } from '@ghostline/modem';
import { renderAll, type SoundName } from './sfx.ts';

const RATES = [8000, 44100, 48000];

describe('device sounds (tty-3d T3-3)', () => {
  it('are finite, at most full scale, short, and the same on every render', () => {
    const a = renderAll(48000);
    const b = renderAll(48000);
    const maxSeconds: Record<SoundName, number> = {
      keyDown: 0.06, keyUp: 0.04, switchOn: 0.08, switchOff: 0.08, printerLine: 0.3, ring: 2.01, handsetDown: 0.21, handsetUp: 0.13,
    };
    for (const [name, list] of Object.entries(a) as [SoundName, Float32Array[]][]) {
      list.forEach((s, i) => {
        expect(s.length, name).toBeGreaterThan(0);
        expect(s.length / 48000, name).toBeLessThanOrEqual(maxSeconds[name]);
        let peak = 0;
        for (const v of s) {
          expect(Number.isFinite(v), name).toBe(true);
          peak = Math.max(peak, Math.abs(v));
        }
        expect(peak, name).toBeLessThanOrEqual(1);
        expect(peak, name).toBeGreaterThan(0.05);
        expect(s).toEqual(b[name][i]);
      });
    }
  });

  it('key variants differ, so fast typing does not sound like one sample looped', () => {
    const { keyDown } = renderAll(48000);
    expect(keyDown[0]).not.toEqual(keyDown[1]);
  });

  it.each(RATES)('never decode as TTY characters at %i Hz', (sr) => {
    const all = renderAll(sr);
    for (const [name, list] of Object.entries(all)) {
      for (const s of list) {
        // Pad with silence so the decoder has a noise floor to work from.
        const padded = new Float32Array(s.length + sr);
        padded.set(s, sr / 2);
        const chars = decodeSamples(padded, { sampleRate: sr }).filter((e) => e.kind === 'char');
        expect(chars, name).toEqual([]);
      }
    }
  });

  it('a long mix (typing, printing, ringing) decodes as nothing', () => {
    const sr = 48000;
    const all = renderAll(sr);
    const mix = new Float32Array(sr * 8);
    const add = (s: Float32Array, at: number) => {
      const o = Math.round(at * sr);
      for (let i = 0; i < s.length && o + i < mix.length; i++) mix[o + i] += s[i];
    };
    add(all.ring[0], 0.2);
    add(all.handsetDown[0], 2.6);
    for (let k = 0; k < 30; k++) {
      add(all.keyDown[k % 4], 3 + k * 0.15);
      add(all.keyUp[k % 4], 3.07 + k * 0.15);
    }
    for (let k = 0; k < 6; k++) add(all.printerLine[k % 3], 3.2 + k * 0.6);
    add(all.switchOff[0], 7.5);
    const chars = decodeSamples(mix, { sampleRate: sr }).filter((e) => e.kind === 'char');
    expect(chars).toEqual([]);
  });
});
