import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TTY_CHARSET, normalizeForTty } from './index.ts';

describe('MC-10 normalizeForTty', () => {
  it('uppercases and keeps TTY characters', () => {
    expect(normalizeForTty('hello, world? 42')).toEqual({ text: 'HELLO, WORLD? 42', dropped: [] });
  });

  it('transliterates accents and typographic characters', () => {
    expect(normalizeForTty('Café “naïve” – don’t… Straße\tØ').text).toBe('CAFE "NAIVE" - DON\'T... STRASSE O');
  });

  it('maps CR LF and lone CR to \\n', () => {
    expect(normalizeForTty('A\r\nB\rC\nD').text).toBe('A\nB\nC\nD');
  });

  it('drops unsupported characters and reports them in order', () => {
    expect(normalizeForTty('a@b%c😀d*')).toEqual({ text: 'ABCD', dropped: ['@', '%', '😀', '*'] });
  });

  it('P2: idempotent for any Unicode string', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 60 }), (s) => {
        const once = normalizeForTty(s).text;
        const twice = normalizeForTty(once);
        expect(twice.text).toBe(once);
        expect(twice.dropped).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('P6: output is in the charset and every input code point is kept, mapped or dropped', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 60 }), (s) => {
        const { text, dropped } = normalizeForTty(s);
        for (const c of text) expect(TTY_CHARSET.has(c)).toBe(true);
        const unified = Array.from(s.replace(/\r\n?/g, '\n'));
        // Each input code point either produced output or is listed in dropped.
        expect(dropped.length).toBeLessThanOrEqual(unified.length);
        for (const d of dropped) expect(unified).toContain(d);
        const keptInputs = unified.length - dropped.length;
        expect(text.length).toBeGreaterThanOrEqual(keptInputs);
      }),
      { numRuns: 300 },
    );
  });
});
