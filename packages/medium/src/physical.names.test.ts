import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '@ghostline/modem';
import { physicalRepair, type PhysicalOptions } from './physical.ts';
import { LOW_CONFIDENCE, type RxChar } from './repair.ts';

// Opt-in `nameRecovery: 'evidence'` (needs `protectNames`): inside a protected name span an edit
// needs decoder evidence (a char below LOW_CONFIDENCE at the flip, or beside the lost char), one
// physically valid known word, and no rival. All sentences were written for these tests; none is
// read from an eval corpus, and the confidence values are set by hand here (a diagnostic).

const frozen: PhysicalOptions = { strictShift: true, protectNames: 'introductions' };
const selective: PhysicalOptions = { ...frozen, nameRecovery: 'evidence' };

function receive(codes: number[], low: number[] = []): RxChar[] {
  let shift: Shift = 'LTRS';
  const out: RxChar[] = [];
  for (const c of codes) {
    if (c === LTRS) shift = 'LTRS';
    else if (c === FIGS) shift = 'FIGS';
    else {
      const ch = codeToChar(c, shift);
      const page = shift;
      if (c === 4) shift = 'LTRS';
      if (ch === '\r' || ch === '\u0000') continue;
      out.push({ ch, code: c, shift: page, confidence: 0.9 });
    }
  }
  return out.map((c, i) => (low.includes(i) ? { ...c, confidence: 0.3 } : c));
}
/** Text as received, with the given received-char indices at low confidence. */
const rx = (t: string, low: number[] = []) => receive(textToCodes(t), low);
const out = (chars: RxChar[], o: PhysicalOptions) => physicalRepair(chars, o).text.replace(/\s+/g, ' ').trim();
/** Received index of the first char of the first occurrence of `needle` in `hay` (letters-only strings). */
const at = (hay: string, needle: string) => hay.indexOf(needle);

describe('nameRecovery: evidence-gated edits inside a protected name span', () => {
  it('low confidence is below the threshold used by the decoder-facing code', () => {
    expect(0.3).toBeLessThan(LOW_CONFIDENCE);
  });

  it('a name at high confidence is untouched, clean or damaged', () => {
    expect(out(rx('MY NAME IS KIM GA'), selective)).toBe('MY NAME IS KIM GA');
    expect(out(rx('MY NAME IS WULL GA'), selective)).toBe('MY NAME IS WULL GA');
    expect(out(rx('MY NAME IS APIL GA'), selective)).toBe('MY NAME IS APIL GA');
  });

  it('a flipped char at low confidence is restored to the one known word it can be', () => {
    const t = 'MY NAME IS WULL GA';
    expect(out(rx(t, [at(t, 'WULL') + 1]), selective)).toBe('MY NAME IS WILL GA');
    // The frozen mode leaves it exactly as received.
    expect(out(rx(t, [at(t, 'WULL') + 1]), frozen)).toBe(t);
  });

  it('a lost char is restored when the doubt sits beside the gap', () => {
    const t = 'MY NAME IS APIL GA';
    expect(out(rx(t, [at(t, 'APIL') + 2]), selective)).toBe('MY NAME IS APRIL GA');
    expect(out(rx(t, [at(t, 'APIL') + 1]), selective)).toBe('MY NAME IS APRIL GA');
    // Doubt at the far end of the token does not support a gap in the middle.
    expect(out(rx(t, [at(t, 'APIL')]), selective)).toBe(t);
  });

  it('a low-confidence char that supports a flip elsewhere does not license it', () => {
    const t = 'MY NAME IS WULL GA'; // the U is the flip; doubt on the last L
    expect(out(rx(t, [at(t, 'WULL') + 3]), selective)).toBe(t);
  });

  it('two known words are possible: the name stays as received', () => {
    const t = 'MY NAME IS BAK GA'; // BACK or BANK
    expect(out(rx(t, [at(t, 'BAK') + 2]), selective)).toBe(t);
    expect(out(rx(t, [at(t, 'BAK') + 1, at(t, 'BAK') + 2]), selective)).toBe(t);
  });

  it('a clean name with doubt on a char but no known word one step away is untouched', () => {
    const t = 'MY NAME IS KIM GA';
    for (let i = 0; i < 3; i++) expect(out(rx(t, [at(t, 'KIM') + i]), selective)).toBe(t);
  });

  it('KNOWN COST: doubt on a clean name can license a wrong edit when one known word is one step away', () => {
    // Nothing in the decoder says the char is wrong, only that it was uncertain. Reported by the eval.
    const t = 'MR YU IS HERE GA';
    expect(out(rx(t, [at(t, 'YU') + 1]), selective)).toBe('MR YOU IS HERE GA');
    expect(out(rx(t, [at(t, 'YU') + 1]), frozen)).toBe(t);
  });

  it('a valid word as a name is never edited, even at low confidence', () => {
    const t = 'MY NAME IS WILL GA';
    for (let i = 0; i < 4; i++) expect(out(rx(t, [at(t, 'WILL') + i]), selective)).toBe(t);
  });

  it('the span is the same as protectNames: a damaged cue protects nothing and gets no special path', () => {
    const a = rx('MY NAMS IS WULL GA', [at('MY NAMS IS WULL GA', 'WULL') + 1]);
    expect(out(a, selective)).toBe(out(a, { strictShift: true }));
  });

  it('without protectNames the option does nothing', () => {
    const t = 'MY NAME IS WULL GA';
    const c = rx(t, [at(t, 'WULL') + 1]);
    expect(out(c, { strictShift: true, nameRecovery: 'evidence' })).toBe(out(c, { strictShift: true }));
  });

  it('is deterministic and reads no clean text: same chars, same output', () => {
    const t = 'MY NAME IS WULL GA';
    const c = rx(t, [at(t, 'WULL') + 1]);
    expect(out(c, selective)).toBe(out(c, selective));
  });
});

describe('nameRecovery leaves the rest of the sentence exactly as frozen mode does', () => {
  const doubt = (s: string, ...words: string[]) => words.flatMap((w) => Array.from({ length: w.length }, (_, i) => at(s, w) + i));
  const same = (text: string, lowWords: string[] = []) => {
    const c = rx(text, doubt(text, ...lowWords));
    expect(out(c, selective)).toBe(out(c, frozen));
    return out(c, selective);
  };

  it('a nearby ordinary damaged word is repaired, with or without doubt on the name', () => {
    const t = 'MY NAME IS KIM AND I NEED HLP TODAY GA';
    expect(same(t)).toBe('MY NAME IS KIM AND I NEED HELP TODAY GA');
    expect(same(t, ['KIM'])).toBe('MY NAME IS KIM AND I NEED HELP TODAY GA');
  });

  it('a damaged ordinary word beside a name, doubt on that word, is still repaired once', () => {
    const t = 'THIS IS OMAR AND I NEED THE DOCTR TODAY GA';
    expect(same(t, ['DOCTR'])).toContain('DOCTOR');
  });

  it('GA and SK stay put and a damaged turn end is repaired as before', () => {
    expect(same('MY NAME IS KIM SK')).toBe('MY NAME IS KIM SK');
    same('MY NAME IS KIM G');
    same('DR YU IS HERE GA', ['GA']);
  });

  it('digits, times and phone numbers are untouched', () => {
    expect(same('MY NAME IS KIM CALL 555-0142 GA', ['CALL'])).toBe('MY NAME IS KIM CALL 555-0142 GA');
    expect(same('MR YU IS HERE AT 5:30 PM GA', ['HERE'])).toBe('MR YU IS HERE AT 5:30 PM GA');
    expect(same('NAME IS TESS ROOM 12 GA')).toBe('NAME IS TESS ROOM 12 GA');
  });

  it('a lost LTRS or FIGS is recovered by the rules, not by this layer', () => {
    // Digits received as letters after a lost FIGS, and letters after a lost LTRS, in a sentence with a name.
    const lostFigs = textToCodes('MY NAME IS KIM CALL 555-0142 GA').filter((_, i, a) => !(a[i] === FIGS && a.slice(0, i).filter((x) => x === FIGS).length === 0));
    const c = receive(lostFigs);
    expect(out(c, selective)).toBe(out(c, frozen));
    const lostLtrs = textToCodes('MY NAME IS KIM CALL 555-0142 NOW GA');
    const j = lostLtrs.lastIndexOf(LTRS);
    if (j >= 0) {
      const c2 = receive(lostLtrs.filter((_, i) => i !== j));
      expect(out(c2, selective)).toBe(out(c2, frozen));
    }
  });
});
