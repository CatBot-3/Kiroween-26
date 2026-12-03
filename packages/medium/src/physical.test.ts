import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '@ghostline/modem';
import { physicalRepair } from './physical.ts';
import type { RxChar } from './repair.ts';

// Synthetic sentences written for these tests. None comes from the LB-3 eval set.

/** What the decoder prints for a code stream (unshift on space; CR dropped), confidence 0.9. */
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
/** Damage the n-th character code (not shift, not space): delete it or flip one bit. */
function damage(text: string, n: number, how: 'drop' | { flip: number }): RxChar[] {
  const codes = textToCodes(text);
  const idx = codes.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
  if (how === 'drop') codes.splice(idx[n], 1);
  else codes[idx[n]] ^= 1 << how.flip;
  return receive(codes);
}
const raw = (c: RxChar[]) => c.map((x) => x.ch).join('');

describe('physicalRepair: inverts one deletion or one bit flip', () => {
  const S = 'PLEASE CALL MY DOCTOR TODAY GA';
  it('restores a bit-flipped letter', () => {
    expect(raw(damage(S, 9, { flip: 0 }))).toBe('PLEASE CALW MY DOCTOR TODAY GA');
    expect(physicalRepair(damage(S, 9, { flip: 0 })).text).toBe(S);
    expect(physicalRepair(damage(S, 16, { flip: 1 })).text).toBe(S);
  });
  it('restores a deleted letter', () => {
    expect(physicalRepair(damage(S, 12, 'drop')).text).toBe(S);
    expect(physicalRepair(damage(S, 9, 'drop')).text).toBe(S);
  });
  it('a deletion reading beats a flip reading five to one (PAD is PAID, not HAD)', () => {
    const r = physicalRepair(damage('I PAID MY BILL GA', 3, 'drop'));
    expect(raw(damage('I PAID MY BILL GA', 3, 'drop'))).toBe('I PAD MY BILL GA');
    expect(r.text).toBe('I PAID MY BILL GA');
  });
  it('restores a letter that was flipped into a space', () => {
    const codes = textToCodes('WE WILL BE THERE SOON GA');
    codes[codes.indexOf(20)] ^= 16; // H (20) -> space (4)
    const chars = receive(codes);
    expect(raw(chars)).toBe('WE WILL BE T ERE SOON GA');
    const r = physicalRepair(chars);
    expect(r.text).toBe('WE WILL BE THERE SOON GA');
    expect(r.edits.map((e) => e.kind)).toEqual(['space-flip']);
  });
});

describe('physicalRepair: leaves alone what it cannot justify', () => {
  it('correct text with an unknown name is unchanged and makes no edit', () => {
    const r = physicalRepair(sent('TELL MARIA TO CALL ME GA'));
    expect(r.text).toBe('TELL MARIA TO CALL ME GA');
    expect(r.edits).toEqual([]);
  });

  it('numbers, times, GA and SK are unchanged', () => {
    for (const t of ['CALL ME AT 3 PM GA', 'THE CODE IS 4417 GA', 'THANK YOU BYE SK']) {
      expect(physicalRepair(sent(t)).text).toBe(t);
    }
  });

  it('a damaged number stays as received', () => {
    const chars = damage('MY CARD ENDS IN 4417 GA', 12, 'drop');
    expect(raw(chars)).toContain('417');
    expect(physicalRepair(chars).text).toBe(raw(chars));
  });

  it('a correct word that is one edit from another word is not changed', () => {
    // HE could be THE with a lost T, but HE is a word and there is no evidence either way.
    const r = physicalRepair(sent('HE ELEVATOR IS BROKEN GA'));
    expect(r.text).toBe('HE ELEVATOR IS BROKEN GA');
  });

  it('an ambiguous token is left exactly as received and reported', () => {
    const chars = sent('THE BOX IS OU THERE GA'); // OU: OUT, OUR or YOU lost a letter
    const r = physicalRepair(chars);
    expect(r.text).toBe('THE BOX IS OU THERE GA');
    expect(r.ambiguous).toEqual(['OU']);
    expect(r.edits).toEqual([]);
  });

  it('a contextual ranker may choose among the candidates but never outside them', () => {
    const chars = sent('THE BOX IS OU THERE GA');
    expect(physicalRepair(chars, { rank: (c) => (c.candidates.includes('OUT') ? 'OUT' : null) }).text).toBe('THE BOX IS OUT THERE GA');
    expect(physicalRepair(chars, { rank: () => 'ELEPHANT' }).text).toBe('THE BOX IS OU THERE GA');
  });

  it('a last token near GA or SK is left to the turn-end rule', () => {
    // "GE" is one edit from GA and from the word GET; the turn-end rule decides, not this layer.
    const r = physicalRepair(sent('PLEASE CALL ME GE'));
    expect(r.edits).toEqual([]);
  });

  it('does not modify its input', () => {
    const chars = damage('PLEASE CALL MY DOCTOR TODAY GA', 9, { flip: 0 });
    const before = JSON.stringify(chars);
    physicalRepair(chars);
    expect(JSON.stringify(chars)).toBe(before);
  });

  it('a low-confidence character raises the flip reading to the same weight as the deletion reading', () => {
    // PAD is PAID (one deleted I) or HAD (P flipped to H). Confident: PAID wins five to one.
    const chars = sent('I PAD MY BILL GA');
    expect(physicalRepair(chars).text).toBe('I PAID MY BILL GA');
    // With the P marked low confidence the two readings are equal. Physics abstains, and the
    // baseline's own one-edit correction (the longer word) stands: see physical.baseline.test.ts.
    const low = chars.map((c, i) => (i === 2 ? { ...c, confidence: 0.1 } : c));
    expect(physicalRepair(low).text).toBe('I PAID MY BILL GA');
  });
});
