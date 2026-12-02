import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  TTY_CHARSET,
  TtyDecoder,
  US_TTY_FIGURES,
  US_TTY_LETTERS,
  decodeSamples,
  encodeText,
  eventsToText,
  normalizeForTty,
  type TtyEvent,
} from './index.ts';

const RATES = [8000, 44100, 48000];
const decodeText = (samples: Float32Array, sampleRate: number) => eventsToText(decodeSamples(samples, { sampleRate }));

const printable = (page: readonly string[]) =>
  page.filter((c) => TTY_CHARSET.has(c) && c !== '\n').join('');

describe('MC-1 clean round trip', () => {
  for (const sampleRate of RATES) {
    it(`every letters-page character at ${sampleRate} Hz`, () => {
      const text = printable(US_TTY_LETTERS);
      expect(decodeText(encodeText(text, { sampleRate }), sampleRate)).toBe(text);
    });
    it(`every figures-page character at ${sampleRate} Hz`, () => {
      const text = printable(US_TTY_FIGURES);
      expect(decodeText(encodeText(text, { sampleRate }), sampleRate)).toBe(text);
    });
    it(`mixed shifts and line breaks at ${sampleRate} Hz`, () => {
      const text = 'HELLO 123 WORLD\nCALL 555-1234 AT 5:30? GA\nOK SK';
      expect(decodeText(encodeText(text, { sampleRate }), sampleRate)).toBe(text);
    });
  }

  const charset = [...TTY_CHARSET];
  const ttyString = fc
    .array(fc.constantFrom(...charset), { minLength: 1, maxLength: 40 })
    .map((a) => a.join(''));

  for (const sampleRate of RATES) {
    it(`P1: decode(encode(s)) == normalize(s) at ${sampleRate} Hz`, () => {
      fc.assert(
        fc.property(ttyString, fc.constantFrom<1 | 1.5 | 2>(1, 1.5, 2), (s, stopBits) => {
          const samples = encodeText(s, { sampleRate, stopBits });
          expect(decodeText(samples, sampleRate)).toBe(normalizeForTty(s).text);
        }),
        { numRuns: sampleRate === 8000 ? 40 : 15 },
      );
    });
  }

  it('MC-8.3: 128-sample streaming gives the same events as one push', () => {
    const sampleRate = 48000;
    const samples = encodeText('STREAM 42 TEST GA', { sampleRate });
    const strip = (ev: TtyEvent[]) => ev.filter((e) => e.kind !== 'signal');
    const one = new TtyDecoder({ sampleRate });
    const whole = strip([...one.push(samples), ...one.flush()]);
    const dec = new TtyDecoder({ sampleRate });
    const parts: TtyEvent[] = [];
    for (let i = 0; i < samples.length; i += 128) parts.push(...dec.push(samples.subarray(i, i + 128)));
    parts.push(...dec.flush());
    expect(strip(parts)).toEqual(whole);
    expect(eventsToText(whole)).toBe('STREAM 42 TEST GA');
  });
});
