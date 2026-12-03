import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '@ghostline/modem';
import { baselineRepair } from './repair.ts';
import { WORDS } from './words.ts';

// Opt-in `strictShift`: LTRS -> FIGS needs affirmative evidence. Names below are synthetic and
// written for these tests; none is read from an eval corpus answer.

const strict = (raw: string) => baselineRepair(raw, { strictShift: true });

/** What our decoder prints for codes (unshift on space), so lost-shift cases are real. */
function receive(codes: number[]): string {
  let shift: Shift = 'LTRS';
  let out = '';
  for (const c of codes) {
    if (c === LTRS) shift = 'LTRS';
    else if (c === FIGS) shift = 'FIGS';
    else {
      const ch = codeToChar(c, shift);
      if (c === 4) shift = 'LTRS';
      if (ch !== '\r' && ch !== '\u0000') out += ch;
    }
  }
  return out;
}
/** The text with its n-th FIGS code lost. */
function loseFigs(text: string, n: number): string {
  const codes = textToCodes(text);
  const at = codes.map((c, i) => (c === FIGS ? i : -1)).filter((i) => i >= 0)[n];
  return receive(codes.filter((_, i) => i !== at));
}

describe('strictShift: unknown letters stay letters', () => {
  it.each(['KOVAR', 'TWELLY', 'MORTEN', 'DUPREE', 'TERRY', 'WIMUNIT', 'ZAKHAR', 'PETTY'])('name %s is not turned into figures', (name) => {
    for (const t of [`THIS IS ${name} GA`, `MR ${name} CAN COME GA`, `ASK FOR ${name} PLEASE GA`, `MY NAME IS ${name} GA`, `WE MET ${name} TODAY GA`]) {
      expect(strict(t)).not.toMatch(/\d/);
    }
  });

  it('shows the class: the default repairer still reads an unknown name as figures', () => {
    expect(baselineRepair('THIS IS TERRY GA')).toBe('THIS IS 53446 GA');
    expect(strict('THIS IS TERRY GA')).toBe('THIS IS TERRY GA');
    expect(baselineRepair('12 KOVAR')).toBe(strict('12 KOVAR')); // not figures-shaped either way
  });

  it('after a number, a name is read as a continuation only if its figures reading is digits (documented ambiguity)', () => {
    for (const n of ['PATEL', 'KOVAR', 'ZAKHAR', 'MORTEN', 'DUPREE']) expect(strict(`ROOM 12 ${n} GA`)).toBe(`ROOM 12 ${n} GA`);
    // A name made only of figures-row letters after a number cannot be told from "12 34": the sender's
    // missing unshift is the evidence the 12 ER case relies on. Strict keeps that case.
    expect(strict('ROOM 12 TERRY GA')).toBe('ROOM 12 53446 GA');
  });

  it('property: no unknown name, in any template, comes out with a digit', () => {
    const syll = fc.constantFrom(...'BCDFGHJKLMNPRSTVWZ').chain((c) => fc.constantFrom(...'AEIOU').map((v) => c + v));
    const name = fc.array(syll, { minLength: 2, maxLength: 4 }).map((a) => a.join('')).filter((w) => !WORDS.has(w));
    const tpl = fc.constantFrom('THIS IS X GA', 'MR X CAN COME GA', 'PLEASE ASK FOR X GA', 'X AND LINDA ARE HOME GA');
    fc.assert(
      fc.property(name, tpl, (w, t) => !/\d/.test(strict(t.replace('X', w)))),
      { seed: 2026, numRuns: 400 },
    );
  });

  it('property: strict never changes text that has no letters-to-figures candidate', () => {
    const word = fc.constantFrom('PLEASE', 'CALL', 'ME', 'BACK', 'TODAY', 'THE', 'DOCTOR', 'AT', 'PM', 'AM', 'HELLO');
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 8 }), (w) => {
        const t = w.join(' ') + ' GA';
        return strict(t) === baselineRepair(t);
      }),
      { seed: 7, numRuns: 200 },
    );
  });
});

describe('strictShift: real lost FIGS is still recovered', () => {
  it.each([
    ['CALL 555-1234 GA', 0],
    ['MY PHONE IS 555-0187 GA', 0],
    ['SEE YOU AT 10:30 GA', 0],
    ['THE CLASS STARTS AT 7:15 TONIGHT GA', 0],
    ['I PAID $25 LAST WEEK GA', 0],
    ['THE TICKET COST $40 GA', 0],
    ['MY ACCOUNT 48213 IS WRONG GA', 0],
    ['MY CARD NUMBER ENDS IN 4417 GA', 0],
    ['THE CODE IS 90417 GA', 0],
    ['ROOM 214 IS READY GA', 0],
  ])('%s', (text, n) => {
    const raw = loseFigs(text, n);
    expect(raw).not.toBe(text);
    expect(strict(raw)).toBe(text);
  });

  it('a digit string with no number word or number before it stays letters (ambiguous)', () => {
    expect(strict(receive(textToCodes('THIS IS 4417 GA').filter((c) => c !== FIGS)))).not.toMatch(/\d/);
  });
});

describe('strictShift: unrelated repairs are kept', () => {
  it('no-unshift sender numbers (12 ER)', () => {
    const sent = (t: string) => receive(textToCodes(t, { unshiftOnSpace: false }));
    for (const t of ['THE CODE IS 12 34 56 GA', 'CALL ME AT 555 867 5309 GA', 'THE DATES ARE 12 04 AND 12 05 GA', 'MY ZIP IS 10 001 GA']) {
      expect(strict(sent(t))).toBe(baselineRepair(sent(t)));
    }
    expect(strict(sent('THE CODE IS 12 34 56 GA'))).toBe('THE CODE IS 12 34 56 GA');
  });

  it('times, lost LTRS-side repairs, word fix, GA and SK', () => {
    expect(strict('AT E PM TODAY')).toBe('AT 3 PM TODAY');
    expect(strict('PLEASE CALL ME TOMOROW')).toBe('PLEASE CALL ME TOMORROW');
    expect(strict('SEE YOU AT 10:30 GA')).toBe('SEE YOU AT 10:30 GA');
    expect(strict('THANKS BYE SK')).toBe('THANKS BYE SK');
    expect(strict('MY APT IS 4B AT 5:30 GA')).toBe('MY APT IS 4B AT 5:30 GA');
    expect(strict('I PAID $25 LAST WEEK GA')).toBe('I PAID $25 LAST WEEK GA');
  });

  it('default options are unchanged by the new argument', () => {
    for (const t of ['MR PATEL CAN COME GA', 'CALL TTTAQWER GA', 'AT E PM TODAY']) expect(baselineRepair(t, {})).toBe(baselineRepair(t));
  });
});
