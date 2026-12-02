import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TTY_CHARSET } from '@ghostline/modem';
import { MAX_REPLY_CHARS, ReplyShaper, postProcessReply } from './reply.ts';

const validTurn = (s: string) => {
  for (const c of s) expect(TTY_CHARSET.has(c), `char ${JSON.stringify(c)} in ${JSON.stringify(s)}`).toBe(true);
  expect(s.length).toBeLessThanOrEqual(MAX_REPLY_CHARS);
  expect(s === 'GA' || s.endsWith(' GA')).toBe(true);
};

/** Model-like text: words, punctuation, lowercase, emoji, newlines, labels and end tokens. */
const modelText = fc
  .array(
    fc.oneof(
      fc.constantFrom('hello', 'THE', 'clinic', 'opens', 'at', '9:30', 'AM.', 'GA', 'SK', 'OR', 'Q', 'café', '😀', '\n', 'REPLY:', '—', '"ok"', '@home', 'GA OR SK'),
      fc.string({ unit: 'grapheme', maxLength: 12 }),
    ),
    { maxLength: 60 },
  )
  .map((a) => a.join(' '));

/** Split a string into random-sized tokens, as a model stream would. */
const tokenized = modelText.chain((s) =>
  fc.array(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 200 }).map((sizes) => {
    const out: string[] = [];
    let i = 0;
    let k = 0;
    while (i < s.length) {
      const n = sizes[k++ % sizes.length];
      out.push(s.slice(i, i + n));
      i += n;
    }
    return { s, tokens: out };
  }),
);

describe('LB-1 postProcessReply', () => {
  it('examples', () => {
    expect(postProcessReply('Sure! The clinic opens at 9:30 am.')).toBe('SURE! THE CLINIC OPENS AT 9:30 AM. GA');
    expect(postProcessReply('REPLY: ok thanks GA')).toBe('OK THANKS GA');
    expect(postProcessReply('bye GA OR SK')).toBe('BYE GA');
    expect(postProcessReply('')).toBe('GA');
    expect(postProcessReply('word '.repeat(60)).length).toBeLessThanOrEqual(140);
  });

  it('property: always TTY charset, at most 140 characters, ends with " GA"', () => {
    fc.assert(fc.property(modelText, (s) => validTurn(postProcessReply(s))), { numRuns: 500 });
  });

  it('property: idempotent', () => {
    fc.assert(
      fc.property(modelText, (s) => {
        expect(postProcessReply(postProcessReply(s))).toBe(postProcessReply(s));
      }),
      { numRuns: 300 },
    );
  });
});

describe('LB-1.2 ReplyShaper (streaming)', () => {
  it('emits whole words as they complete and a single GA at the end', () => {
    const sh = new ReplyShaper();
    expect(sh.push('REP')).toBe('');
    expect(sh.push('LY: Hel')).toBe('');
    expect(sh.push('lo the')).toBe('HELLO');
    expect(sh.push('re friend GA')).toBe(' THERE FRIEND');
    expect(sh.finish()).toBe(' GA');
    expect(sh.sent).toBe('HELLO THERE FRIEND GA');
  });

  it('property: streamed chunks form a valid turn equal to postProcessReply of the whole text', () => {
    fc.assert(
      fc.property(tokenized, ({ s, tokens }) => {
        const sh = new ReplyShaper();
        let out = '';
        for (const t of tokens) out += sh.push(t);
        out += sh.finish();
        validTurn(out);
        expect(out).toBe(postProcessReply(s));
      }),
      { numRuns: 500 },
    );
  });
});
