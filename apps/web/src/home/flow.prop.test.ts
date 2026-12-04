import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { encodeCodes, normalizeForTty, textToCodes, TTY_CHARSET } from '@ghostline/modem';
import { buildFlow, codeAt } from './flow.ts';

// TTY characters plus a few with no code; no CR (the diagram's text field is one line).
const unit = fc.constantFrom(...[...TTY_CHARSET].filter((c) => c !== '\r'), 'é', 'a', 'z', '☺', '€', '\t');
const text = fc.string({ unit, maxLength: 60 });

describe('buildFlow properties (site-flow SF-4.2, SF-4.3)', () => {
  it('codes are exactly what the encoder sends for the text', () => {
    fc.assert(
      fc.property(text, (s) => {
        expect(buildFlow(s).codes.map((c) => c.code)).toEqual(textToCodes(normalizeForTty(s).text));
      }),
      { seed: 20261204, numRuns: 300 },
    );
  });
  it('the duration is the length of the rendered tones, within one sample', () => {
    fc.assert(
      fc.property(text, fc.constantFrom(8000, 44100, 48000), (s, sampleRate) => {
        const f = buildFlow(s);
        if (!f.codes.length) return;
        const n = encodeCodes(f.codes.map((c) => c.code), { sampleRate }).length;
        expect(Math.abs(f.duration * sampleRate - n)).toBeLessThanOrEqual(1);
      }),
      { seed: 20261204, numRuns: 120 },
    );
  });
  it('codeAt walks through every code once, in order', () => {
    fc.assert(
      fc.property(text, (s) => {
        const f = buildFlow(s);
        const seen: number[] = [];
        for (let t = 0; t <= f.duration + 0.05; t += f.perCode / 4) {
          const i = codeAt(f, t);
          if (i >= 0 && seen[seen.length - 1] !== i) seen.push(i);
        }
        expect(seen).toEqual(f.codes.map((_, i) => i));
      }),
      { seed: 20261204, numRuns: 150 },
    );
  });
  it('every character is either sent or listed as dropped', () => {
    fc.assert(
      fc.property(text, (s) => {
        const f = buildFlow(s);
        for (const c of f.chars) {
          if (c.sent) expect(c.codes.length).toBeGreaterThan(0);
          else expect(f.dropped).toContain(c.ch);
        }
      }),
      { seed: 20261204, numRuns: 200 },
    );
  });
});
