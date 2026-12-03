import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '@ghostline/modem';
import { baselineRepair, type RepairOptions } from './repair.ts';
import { physicalRepair } from './physical.ts';
import type { RxChar } from './repair.ts';
import { WORDS } from './words.ts';

// Opt-in `protectNames`: an out-of-vocabulary name right after an explicit name-introduction or
// title cue is not "corrected" into a nearby common word. All names and sentences below were
// written for these tests; none is read from an eval corpus.

const explicit: RepairOptions = { strictShift: true, protectNames: 'explicit' };
const intro: RepairOptions = { strictShift: true, protectNames: 'introductions' };
const off: RepairOptions = { strictShift: true };

function receiveChars(codes: number[]): RxChar[] {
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
  return out;
}
const sent = (t: string) => receiveChars(textToCodes(t));
const raw = (c: RxChar[]) => c.map((x) => x.ch).join('');
/** The n-th letter code (not shift, not space) deleted, or with one bit flipped. */
function damage(text: string, n: number, how: 'drop' | { flip: number }): RxChar[] {
  const codes = textToCodes(text);
  const idx = codes.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
  if (how === 'drop') codes.splice(idx[n], 1);
  else codes[idx[n]] ^= 1 << how.flip;
  return receiveChars(codes);
}

// Names the existing corrector changes (checked below) and names it leaves alone.
const NEAR_WORD_NAMES = ['YU', 'ONG', 'AL', 'KIM', 'BEN', 'TIM', 'ROY', 'SUE', 'LIN', 'MAI', 'ALI', 'ABE', 'ARI', 'WADE'];
const PLAIN_NAMES = ['OSCAR', 'NADIA', 'BRENDA', 'KWAME', 'PRIYA', 'OKAFOR', 'HUGO', 'TOMAS'];
const EXPLICIT_TEMPLATES = ['MY NAME IS X GA', 'NAME IS X GA', 'DR X GA', 'MR X CAN COME AT NOON GA', 'MRS X IS HERE GA', 'MS X WILL CALL BACK GA', 'MISS X IS NOT HERE GA', 'PROF X TEACHES TODAY GA'];
const INTRO_TEMPLATES = ['THIS IS X GA', 'HELLO THIS IS X CALLING ABOUT THE BILL GA', 'HI THIS IS X GA', 'GOOD MORNING THIS IS X FROM THE CLINIC GA'];

describe('protectNames: the class exists without the option', () => {
  it('the default corrector changes clean names into nearby words', () => {
    const changed = NEAR_WORD_NAMES.filter((n) => baselineRepair(`MY NAME IS ${n} GA`) !== `MY NAME IS ${n} GA`);
    expect(changed.length).toBeGreaterThanOrEqual(10);
  });
  it('without the option the output is exactly what it was', () => {
    for (const n of NEAR_WORD_NAMES) {
      const t = `MY NAME IS ${n} GA`;
      expect(baselineRepair(t, { strictShift: true, protectNames: undefined })).toBe(baselineRepair(t, { strictShift: true }));
      expect(baselineRepair(t)).toBe(baselineRepair(t, {}));
    }
  });
});

describe('protectNames: clean names after explicit cues are left exactly as sent', () => {
  for (const level of [explicit, intro]) {
    it(`diverse names, ${level.protectNames}`, () => {
      for (const n of [...NEAR_WORD_NAMES, ...PLAIN_NAMES]) {
        for (const t of EXPLICIT_TEMPLATES) {
          const text = t.replace('X', n);
          expect(baselineRepair(text, level)).toBe(text);
        }
      }
    });
  }
  it('introductions level also covers a line-initial "THIS IS", after a greeting', () => {
    for (const n of [...NEAR_WORD_NAMES, ...PLAIN_NAMES]) {
      for (const t of INTRO_TEMPLATES) {
        const text = t.replace('X', n);
        expect(baselineRepair(text, intro)).toBe(text);
      }
    }
  });
  it('explicit level does not treat "THIS IS" as a name cue', () => {
    expect(baselineRepair('HELLO THIS IS TIM GA', explicit)).toBe(baselineRepair('HELLO THIS IS TIM GA', off));
    expect(baselineRepair('HELLO THIS IS TIM GA', explicit)).not.toBe('HELLO THIS IS TIM GA');
  });
  it('a surname that ends the sentence is protected too', () => {
    for (const [a, b] of [['KIM', 'ONG'], ['ROY', 'LIN'], ['ALI', 'YU']]) {
      const text = `MY NAME IS ${a} ${b} GA`;
      expect(baselineRepair(text, intro)).toBe(text);
      expect(baselineRepair(`HELLO THIS IS ${a} ${b} GA`, intro)).toBe(`HELLO THIS IS ${a} ${b} GA`);
    }
  });
});

describe('protectNames: names next to punctuation', () => {
  it('trailing marks do not break the span and are kept', () => {
    for (const t of ['DR YU, PLEASE CALL GA', 'MY NAME IS KIM. GA', 'MR TIM? GA', 'MS SUE: HELLO GA', 'MR. ONG IS HERE GA', 'HELLO, THIS IS ROY. GA']) {
      expect(baselineRepair(t, intro)).toBe(t);
    }
  });
  it('a damaged ordinary word after the name is still repaired', () => {
    expect(baselineRepair('DR YU, THE OFICE IS CLOSED GA', intro)).toBe('DR YU, THE OFFICE IS CLOSED GA');
  });
});

describe('protectNames: ordinary damaged words outside a name context are still repaired', () => {
  const same = (t: string) => expect(baselineRepair(t, intro)).toBe(baselineRepair(t, off));
  it('no cue, no change from the option', () => {
    for (const t of ['THE BUS WAS LAE GA', 'I NEED HLP WITH MY BILL GA', 'PLEASE CALL THE OFICE TODAY GA', 'KIM WILL CALL TIME GA']) same(t);
    expect(baselineRepair('THE BUS WAS LAE GA', intro)).toBe('THE BUS WAS LATE GA');
  });
  it('a damaged word beside a cue, not directly after it, is repaired', () => {
    expect(baselineRepair('MY NAME IS KIM AND I NEED HLP GA', intro)).toBe('MY NAME IS KIM AND I NEED HELP GA');
    expect(baselineRepair('DR YU SAYS THE BUS IS LAE GA', intro)).toBe('DR YU SAYS THE BUS IS LATE GA');
    expect(baselineRepair('MR OKAFOR HAS AN APOINTMENT GA', intro)).toBe('MR OKAFOR HAS AN APPOINTMENT GA');
  });
  it('"THIS IS" in the middle of a sentence is not an introduction', () => {
    expect(baselineRepair('I KNOW THIS IS IMPORTNT GA', intro)).toBe('I KNOW THIS IS IMPORTANT GA');
  });
});

describe('protectNames: ambiguous context stays conservative', () => {
  it('"I AM" and "CALL ME" are not name cues (I AM TIRED, CALL ME BACK)', () => {
    for (const t of ['I AM TIM GA', 'PLEASE CALL ME KIM GA', 'ASK FOR ROY GA']) {
      expect(baselineRepair(t, intro)).toBe(baselineRepair(t, off));
    }
  });
  it('a damaged cue gives no protection', () => {
    expect(baselineRepair('MY NAE IS KIM GA', intro)).toBe(baselineRepair('MY NAE IS KIM GA', off));
    expect(baselineRepair('MY NAME S KIM GA', intro)).toBe(baselineRepair('MY NAME S KIM GA', off));
  });
  it('a title or cue with nothing after it, or only GA, is left to the existing rules', () => {
    for (const t of ['MY NAME IS GA', 'DR GA', 'MR', 'THIS IS GA']) expect(baselineRepair(t, intro)).toBe(baselineRepair(t, off));
  });
  it('a title does not reach across a line break', () => {
    expect(baselineRepair('DR\nYU GA', explicit)).toBe(baselineRepair('DR\nYU GA', off));
  });
  it('a second token is protected only when it is unknown and ends the sentence', () => {
    // KIM is protected; "CALLNG" is not directly after the cue and is a word fix as before.
    expect(baselineRepair('MY NAME IS KIM CALLNG ABOUT MY BILL GA', intro)).toBe('MY NAME IS KIM CALLING ABOUT MY BILL GA');
  });
  it('known words after a cue are untouched either way', () => {
    for (const t of ['DR WHO GA', 'NAME IS WILL GA', 'MR GREEN GA']) expect(baselineRepair(t, intro)).toBe(baselineRepair(t, off));
  });
});

describe('protectNames: lost-shift, times, numbers and turn end are left alone', () => {
  it('phone, clock time and GA repair still work next to a protected name', () => {
    const t = 'MY NAME IS KIM CALL ME AT 555-0142 GA';
    expect(baselineRepair(t, intro)).toBe(t);
    // Lost FIGS: the phone number arrives as letters.
    const codes = textToCodes(t);
    const at = codes.map((c, i) => (c === FIGS ? i : -1)).filter((i) => i >= 0)[0];
    codes.splice(at, 1);
    const garbled = raw(receiveChars(codes));
    expect(garbled).not.toBe(t);
    // Same repair as without the option, except the name keeps its spelling (off reads KIM as HIM).
    expect(baselineRepair(garbled, intro)).toBe(baselineRepair(garbled, off).replace('HIM', 'KIM'));
    expect(baselineRepair('DR YU IS FREE AT E PM GA', intro)).toBe('DR YU IS FREE AT 3 PM GA');
    expect(baselineRepair('MY NAME IS ROY G', intro)).toBe('MY NAME IS ROY GA');
  });
  it('a name that is really figures (lost LTRS) is not frozen', () => {
    // After a title, a token read on the wrong page is not a letters token, so it is not a name span.
    const t = 'DR 8-4';
    expect(baselineRepair(t, intro)).toBe(baselineRepair(t, off));
  });
});

describe('protectNames: physicalRepair', () => {
  const opts = { strictShift: true, protectNames: 'introductions' as const };
  const base = { strictShift: true };
  it('clean names pass through unchanged', () => {
    for (const n of [...NEAR_WORD_NAMES, ...PLAIN_NAMES]) {
      const t = `MY NAME IS ${n} AND I NEED HELP GA`;
      expect(physicalRepair(sent(t), opts).text).toBe(t);
    }
  });
  it('the physical layer does not turn a name one deleted code from a word into that word', () => {
    // TOM is not in the word list; TOMB or ATOM would be one code away.
    for (const n of ['TOM', 'DAN', 'JAN', 'ERIK', 'KARL']) {
      const t = `DR ${n} IS HERE GA`;
      expect(physicalRepair(sent(t), opts).text).toBe(t);
    }
  });
  it('other damaged words in the same sentence are still repaired', () => {
    const t = 'MY NAME IS KIM AND MY DOCTOR CALLED TODAY GA';
    const i = t.replace(/ /g, '').indexOf('DOCTOR');
    const d = damage(t, i + 1, 'drop'); // DOCTOR loses its O
    expect(raw(d)).toContain('DCTOR');
    expect(physicalRepair(d, opts).text).toBe(t);
  });
  it('a damaged name is not repaired into a word (the cost of freezing)', () => {
    // KIM with its I dropped: without protection the rules read KM as a word; with it, as received.
    const t = 'MY NAME IS KIM GA';
    const d = damage(t, 9, 'drop');
    expect(raw(d)).toBe('MY NAME IS KM GA');
    expect(physicalRepair(d, opts).text).toBe('MY NAME IS KM GA');
  });
  it('without the option nothing changes', () => {
    const t = 'MY NAME IS KIM GA';
    expect(physicalRepair(sent(t), base).text).toBe(physicalRepair(sent(t), { ...base, protectNames: undefined }).text);
  });
});

describe('protectNames: properties', () => {
  const C = 'BCDFGHJKLMNPRSTVWZ';
  const V = 'AEIOU';
  const name = fc
    .array(fc.tuple(fc.integer({ min: 0, max: C.length - 1 }), fc.integer({ min: 0, max: V.length - 1 })), { minLength: 1, maxLength: 3 })
    .map((p) => p.map(([c, v]) => C[c] + V[v]).join(''))
    .filter((w) => !WORDS.has(w));
  it('any unknown name after a cue is returned exactly as received', () => {
    fc.assert(
      fc.property(name, fc.constantFrom(...EXPLICIT_TEMPLATES), (n, tpl) => {
        const text = tpl.replace('X', n);
        expect(baselineRepair(text, intro)).toBe(text);
      }),
      { numRuns: 400 },
    );
  });
  it('a sentence without any cue is repaired exactly as without the option', () => {
    const ordinary = ['THE', 'BUS', 'WAS', 'LAE', 'HLP', 'OFICE', 'CALL', 'SOON', 'PLEASE', 'KIM', 'TIME', 'AT', 'NOON', 'CLINC', 'MY', 'BILL', 'I', 'AM', 'ASK', 'FOR'];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...ordinary), { minLength: 1, maxLength: 9 }), (ws) => {
        const text = ws.join(' ') + ' GA';
        expect(baselineRepair(text, intro)).toBe(baselineRepair(text, off));
      }),
      { numRuns: 300 },
    );
  });
});
