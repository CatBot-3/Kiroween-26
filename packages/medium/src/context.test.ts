import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '@ghostline/modem';
import { contextRank, contextRanker, contextReconsider, contextScore, pairScore } from './context.ts';
import { physicalRepair } from './physical.ts';
import type { RxChar } from './repair.ts';

// Synthetic sentences written for these tests. None comes from the LB-3 eval sets.

function receive(codes: number[]): RxChar[] {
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
const sent = (text: string) => receive(textToCodes(text));
/** Delete the code of the character at position `pos` of a letters-and-spaces text. */
function drop(text: string, pos: number): RxChar[] {
  const codes = textToCodes(text);
  expect(codes.length).toBe(text.length + 1); // one code per character plus the leading LTRS
  codes.splice(pos + 1, 1);
  return receive(codes);
}
const ranker = contextRanker();

describe('context prior', () => {
  it('scores what fits and what does not', () => {
    expect(pairScore('IN', 'THE')).toBe(1);
    expect(pairScore('IN', 'HE')).toBeLessThan(0);
    expect(pairScore('THE', 'WILL')).toBeLessThan(0);
    expect(pairScore('THANK', 'YOU')).toBe(2);
    expect(pairScore('ON', 'FRIDAY')).toBe(2);
    expect(pairScore('ZZZ', 'IN')).toBe(0); // unknown words give no evidence
    expect(contextScore('GO IN', 'THE', 'ROOM GA')).toBeGreaterThan(contextScore('GO IN', 'HE', 'ROOM GA'));
  });

  it('abstains when the context is silent or tied', () => {
    expect(contextRank({ token: 'FOM', candidates: ['FROM', 'FORM'], weights: [1, 1], before: 'ZQX', after: 'ZQX GA' })).toBeNull();
    expect(contextRank({ token: 'X', candidates: [], weights: [], before: '', after: '' })).toBeNull();
    // Valid word, context equally happy with it: keep it.
    expect(contextReconsider({ token: 'OUR', candidates: ['YOUR'], weights: [1], before: 'CHECK', after: 'EMAIL GA' })).toBeNull();
  });

  it('only ever returns one of the candidates', () => {
    const r = contextRank({ token: 'FOM', candidates: ['FROM', 'FORM'], weights: [1, 1], before: 'FILL OUT THE', after: 'GA' });
    expect(['FORM', null]).toContain(r);
    expect(r).toBe('FORM');
  });
});

describe('physicalRepair with the contextual ranker', () => {
  it('ranks an ambiguous token by its neighbours', () => {
    // FOM is FROM or FORM; the words around it decide when they are strong enough.
    const a = drop('WE GOT A LETTER FROM THE BANK GA', 'WE GOT A LETTER FROM THE BANK GA'.indexOf('FROM') + 1);
    expect(a.map((c) => c.ch).join('')).toContain('FOM');
    expect(physicalRepair(a).text).toContain('FOM'); // default: ambiguous, left alone
    // Only one point of evidence (FROM fits before THE, FORM is neutral): the ranker abstains.
    expect(physicalRepair(a, ranker).text).toContain('FOM');
    const b = drop('PLEASE SEND THE FORM TODAY GA', 'PLEASE SEND THE FORM TODAY GA'.indexOf('FORM') + 2);
    expect(physicalRepair(b).text).toContain('FOM');
    expect(physicalRepair(b, ranker).text).toBe('PLEASE SEND THE FORM TODAY GA');
  });

  it('reconsiders a short valid word only with strong context evidence', () => {
    const s = 'WE LEFT THE KEYS IN THE CAR GA';
    const d = drop(s, s.lastIndexOf('THE')); // the T of the second THE: "IN HE CAR"
    expect(d.map((c) => c.ch).join('')).toBe('WE LEFT THE KEYS IN HE CAR GA');
    expect(physicalRepair(d).text).toBe('WE LEFT THE KEYS IN HE CAR GA'); // default never touches a valid word
    expect(physicalRepair(d, ranker).text).toBe(s);
  });

  it('leaves a valid word alone when the sentence reads fine', () => {
    const d = drop('PLEASE SPELL YOUR LAST NAME GA', 'PLEASE SPELL '.length); // YOUR -> OUR reads fine, so no edit
    expect(physicalRepair(d, ranker).text).toBe(physicalRepair(d).text);
  });

  it('adds no edit to clean text: names, times, phone numbers, GA and SK', () => {
    for (const s of [
      'THIS IS RITA JONES CALLING FROM DENVER GA',
      'MEET ME AT 4:45 PM GA',
      'MY PHONE IS 555-0123 GA',
      'I AM IN THE CAR NOW SK',
      'WE LEFT THE KEYS IN THE CAR GA',
      'WHAT IS THE TIME GA',
      'IT IS ON THE TABLE AND I AM OK GA',
      'HE IS A GOOD DOCTOR GA',
    ]) {
      expect(physicalRepair(sent(s), ranker).text, s).toBe(physicalRepair(sent(s)).text);
    }
  });

  it('never edits GA, SK, AM or PM, or a token after a number', () => {
    const r = physicalRepair(sent('SEE YOU AT 5 PM GA'), ranker);
    expect(r.text).toBe('SEE YOU AT 5 PM GA');
    expect(r.edits).toEqual([]);
  });

  it('the hooks are not used unless passed in', () => {
    const d = drop('WE LEFT THE KEYS IN THE CAR GA', 'WE LEFT THE KEYS IN '.length);
    expect(physicalRepair(d, {}).text).toBe(physicalRepair(d).text);
  });
});
