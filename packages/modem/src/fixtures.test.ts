import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeSamples, decodeWav, eventsToText, normalizeForTty } from './index.ts';

const dir = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
const wavs = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.wav')) : [];
const minimodemWavs = wavs.filter((f) => f.includes('_minimodem_'));
const minimodemRx = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.minimodem-rx.txt')) : [];

function decodeFile(name: string): string {
  const { sampleRate, samples } = decodeWav(new Uint8Array(readFileSync(dir + name)));
  return eventsToText(decodeSamples(samples, { sampleRate }));
}

describe('committed fixtures', () => {
  it('fixtures exist', () => {
    expect(wavs.length).toBeGreaterThan(0);
  });

  for (const f of wavs) {
    it(`${f} decodes to its .txt`, () => {
      const expected = readFileSync(dir + f.replace(/\.wav$/, '.txt'), 'utf8');
      expect(decodeFile(f)).toBe(expected);
    });
  }
});

describe('MC-2 minimodem oracle', () => {
  // MC-2.3: when minimodem output is missing these show as skipped, never as passed.
  const why = ' [skipped when minimodem output is missing: run `pnpm fixtures` on Linux, WSL or CI]';
  it('minimodem output is committed, so MC-2 runs (task 13.4)', () => {
    expect(minimodemWavs.length).toBeGreaterThanOrEqual(12);
    expect(minimodemRx.length).toBeGreaterThanOrEqual(8);
  });
  it.skipIf(minimodemWavs.length === 0)('MC-2.1: every minimodem fixture decodes with 0 errors' + why, () => {
    for (const f of minimodemWavs) {
      const expected = normalizeForTty(readFileSync(dir + f.replace(/\.wav$/, '.txt'), 'utf8')).text;
      expect(decodeFile(f), f).toBe(expected);
    }
  });
  it.skipIf(minimodemRx.length === 0)('MC-2.2: minimodem decodes our encoder output with 0 errors' + why, () => {
    for (const f of minimodemRx) {
      const expected = readFileSync(dir + f.replace(/\.minimodem-rx\.txt$/, '.txt'), 'utf8');
      // minimodem prints CR LF as line breaks; compare on normalized text.
      expect(normalizeForTty(readFileSync(dir + f, 'utf8')).text.trim(), f).toBe(expected.trim());
    }
  });
});
