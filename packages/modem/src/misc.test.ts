import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cer, decodeSamples, decodeWav, encodeText, encodeWav, eventsToText, type TtyEvent } from './index.ts';

describe('eventsToText', () => {
  const ch = (char: string): TtyEvent => ({ kind: 'char', char, code: 0, shift: 'LTRS', t0: 0, t1: 0, confidence: 1 });
  it('folds CR LF, lone CR and lone LF into newlines and drops NUL/BEL', () => {
    expect(eventsToText(['A', '\r', '\n', 'B', '\r', 'C', '\n', 'D', '\u0000', '\u0007'].map(ch))).toBe('A\nB\nC\nD');
  });
});

describe('cer', () => {
  it('counts substitutions, deletions and insertions', () => {
    expect(cer('HELLO', 'HELLO').errors).toBe(0);
    expect(cer('HELLO', 'HELO').errors).toBe(1);
    expect(cer('HELLO', 'HELLLO').errors).toBe(1);
    expect(cer('HELLO', 'JELLO').cer).toBeCloseTo(0.2);
    expect(cer('', '').cer).toBe(0);
  });
});

describe('WAV', () => {
  it('round-trips 16-bit PCM and decodes through the modem', () => {
    const x = encodeText('WAV OK', { sampleRate: 8000 });
    const { sampleRate, samples } = decodeWav(encodeWav(x, 8000));
    expect(sampleRate).toBe(8000);
    expect(samples.length).toBe(x.length);
    expect(eventsToText(decodeSamples(samples, { sampleRate }))).toBe('WAV OK');
  });

  it('rejects non-WAV data with a clear message', () => {
    expect(() => decodeWav(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toThrow(/Not a WAV/);
  });

  it('mixes stereo to mono and reads float32', () => {
    const frames = 4;
    const buf = new ArrayBuffer(44 + frames * 8);
    const v = new DataView(buf);
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + frames * 8, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 2, true); v.setUint32(24, 8000, true);
    v.setUint32(28, 64000, true); v.setUint16(32, 8, true); v.setUint16(34, 32, true); w(36, 'data'); v.setUint32(40, frames * 8, true);
    for (let i = 0; i < frames; i++) { v.setFloat32(44 + i * 8, 0.5, true); v.setFloat32(48 + i * 8, -0.25, true); }
    const { samples } = decodeWav(new Uint8Array(buf));
    expect(Array.from(samples)).toEqual([0.125, 0.125, 0.125, 0.125]);
  });
});

describe('MC-8.1 no DOM or Node APIs in packages/modem', () => {
  it('source files reference no browser or Node globals', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const banned = /\b(window|document|navigator|AudioContext|HTMLElement)\b|\brequire\(|\bBuffer\.|from ['"]node:|(?<![.\w])process\./;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f.endsWith('.test.ts')) continue;
      const src = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(src, f).not.toMatch(banned);
    }
  });
});
