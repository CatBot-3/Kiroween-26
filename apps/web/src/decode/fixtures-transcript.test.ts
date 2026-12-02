import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeWav, encodeText } from '@ghostline/modem';
import { decodeInChunks } from './decodeChunks.ts';
import { buildTranscript, transcriptText } from './transcript.ts';

const dir = fileURLToPath(new URL('../../../../fixtures/', import.meta.url));

describe('RD-2 sample fixtures', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.wav'))) {
    it(`${f}: clean transcript equals its .txt`, () => {
      const { sampleRate, samples } = decodeWav(new Uint8Array(readFileSync(dir + f)));
      const t = buildTranscript(decodeInChunks(samples, sampleRate));
      expect(transcriptText(t, 'clean')).toBe(readFileSync(dir + f.replace(/\.wav$/, '.txt'), 'utf8'));
    });
  }
});

describe('RD-1 speed', () => {
  it('decodes 5 minutes of TTY audio at 16 kHz in under 5 s', () => {
    const fs = 16000;
    // About 5 minutes: 1900+ characters at ~6 characters per second.
    const text = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG 0123456789. '.repeat(34);
    const samples = encodeText(text, { sampleRate: fs });
    expect(samples.length / fs).toBeGreaterThan(300);
    const t = performance.now();
    const events = decodeInChunks(samples, fs);
    const secs = (performance.now() - t) / 1000;
    expect(secs).toBeLessThan(5);
    expect(transcriptText(buildTranscript(events), 'clean')).toBe(text);
  });
});
