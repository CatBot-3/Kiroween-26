import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '@ghostline/modem';
import { baselineRepair, type RxChar } from './repair.ts';
import { physicalRepair } from './physical.ts';

// Synthetic sentences written for these tests. None comes from the LB-3 eval set.

function receive(codes: number[], confidence = 0.9): RxChar[] {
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
      out.push({ ch, code: c, shift: page, confidence });
    }
  }
  return out;
}
/** Flip one bit of the n-th letter code (shift and space codes are not counted). */
function flip(text: string, n: number, bit: number): RxChar[] {
  const codes = textToCodes(text);
  const idx = codes.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
  codes[idx[n]] ^= 1 << bit;
  return receive(codes);
}
const raw = (c: RxChar[]) => c.map((x) => x.ch).join('');

describe('physicalRepair is baseline first', () => {
  it('keeps a valid baseline correction when the physical layer abstains', () => {
    // PAD: deleted I (PAID) or flipped P (HAD). With the P at low confidence the two readings
    // weigh the same, so physics alone abstains. The baseline's one-edit fix still stands.
    const chars = receive(textToCodes('I PAD MY BILL GA')).map((c, i) => (i === 2 ? { ...c, confidence: 0.1 } : c));
    expect(baselineRepair(raw(chars))).toBe('I PAID MY BILL GA');
    const r = physicalRepair(chars);
    expect(r.text).toBe('I PAID MY BILL GA');
    expect(r.edits).toEqual([]);
  });

  it('keeps every baseline correction when physics has nothing to add', () => {
    const chars = receive(textToCodes('PLEASE CALL MY OCTOR TODAY GA'));
    expect(physicalRepair(chars).text).toBe(baselineRepair(raw(chars)));
  });

  it('adds a correction on a token the baseline left as received', () => {
    // CALT is CALL with one flipped bit. Several words are one edit away (CALL, CALM), so the baseline's
    // unique-word rule abstains; the code says it is CALL.
    const chars = flip('PLEASE CALL MY DOCTOR TODAY GA', 9, 1);
    expect(raw(chars)).toBe('PLEASE CALT MY DOCTOR TODAY GA');
    expect(baselineRepair(raw(chars))).toBe(raw(chars));
    const r = physicalRepair(chars);
    expect(r.text).toBe('PLEASE CALL MY DOCTOR TODAY GA');
    expect(r.edits).toEqual([{ kind: 'token', from: 'CALT', to: 'CALL' }]);
  });
});

describe('physicalRepair controls', () => {
  it('a clean unknown name and a clean sentence are unchanged', () => {
    for (const t of ['TELL MARIA TO CALL ME GA', 'MY NAME IS ALEX AND I LIVE ON MAIN STREET GA']) {
      const r = physicalRepair(receive(textToCodes(t)));
      expect(r.text).toBe(t);
      expect(r.edits).toEqual([]);
    }
  });

  it('protected numbers, times, a phone number and GA/SK stay as sent', () => {
    for (const t of ['MY NUMBER IS 555-0142 PLEASE CALL BACK GA', 'THE HEAT IS OUT IN APT 4B SINCE 7 AM GA', 'CALL ME AT 10:30 PM SK']) {
      const r = physicalRepair(receive(textToCodes(t)));
      expect(r.text).toBe(t);
      expect(r.edits).toEqual([]);
    }
  });

  it('a token after a number is not edited', () => {
    // 4417 then ENDS-like unknown: the damaged token follows a number, so it stays as received.
    // CALL with a bit flipped in its last L reads CALT. Alone it is repaired; after a number it is not.
    const damage = (t: string) => flip(t, t.replace(/ /g, '').lastIndexOf('L'), 1);
    expect(physicalRepair(damage('NOTE THE CALL ME GA')).edits.map((e) => e.to)).toEqual(['CALL']);
    const chars = damage('NOTE 4417 CALL ME GA');
    expect(raw(chars)).toBe('NOTE 4417 CALT ME GA');
    expect(physicalRepair(chars).edits).toEqual([]);
  });
});
