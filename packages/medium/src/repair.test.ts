import { describe, expect, it } from 'vitest';
import { decodeSamples, encodeCodes, textToCodes, LTRS, FIGS, type CharEvent } from '@ghostline/modem';
import { baselineRepair, buildRepairInput } from './repair.ts';
import { SseParser, formatSse, validateRequest, type MediumEvent } from './protocol.ts';

const toChars = (codes: number[]) =>
  decodeSamples(encodeCodes(codes, { sampleRate: 8000 }), { sampleRate: 8000 })
    .filter((e): e is CharEvent => e.kind === 'char')
    .map((e) => ({ ch: e.char, code: e.code, shift: e.shift, confidence: e.confidence }));

/** Decode text whose codes had the n-th shift code removed (a lost LTRS/FIGS). */
function decodeWithDroppedShift(text: string, n: number) {
  const codes = textToCodes(text);
  const shifts = codes.map((c, i) => (c === LTRS || c === FIGS ? i : -1)).filter((i) => i >= 0);
  return toChars(codes.filter((_, i) => i !== shifts[n]));
}

/** Decode text sent by a TTY that does not unshift on space (no FIGS repeated after a space). */
const decodeNoUnshiftSender = (text: string) => toChars(textToCodes(text, { unshiftOnSpace: false }));
const text = (chars: Array<{ ch: string }>) => chars.map((c) => c.ch).join('');

describe('LB-8.1 buildRepairInput', () => {
  it('flags a lost FIGS (a number read as letters) and gives the exact figures reading', () => {
    const chars = decodeWithDroppedShift('CALL 555-1234 GA', 1);
    const input = buildRepairInput(chars);
    expect(input.raw).toBe('CALL TTTAQWER GA');
    expect(input.confidence).toHaveLength(input.raw.length);
    expect(input.candidates.map((c) => c.alt)).toContain('555-1234');
  });

  it('flags letters right after figures + space (sender that does not unshift) with their figures reading', () => {
    const chars = decodeNoUnshiftSender('THE CODE IS 12 34 GA');
    const input = buildRepairInput(chars);
    expect(input.raw).toBe('THE CODE IS 12 ER GA');
    expect(input.candidates.map((c) => c.alt)).toContain('34');
  });

  it('a known word after figures + space is not flagged', () => {
    const input = buildRepairInput(toChars(textToCodes('AT 3 PM GA')));
    expect(input.raw).toBe('AT 3 PM GA');
    expect(input.candidates).toEqual([]);
  });

  it('low-confidence characters become candidates', () => {
    const input = buildRepairInput([
      { ch: 'H', code: 20, shift: 'LTRS', confidence: 0.9 },
      { ch: 'E', code: 1, shift: 'LTRS', confidence: 0.2 },
    ]);
    expect(input.candidates).toEqual([{ start: 1, end: 2, alt: '3' }]);
  });
});

describe('baselineRepair', () => {
  it('undoes a lost FIGS (number read as letters)', () => {
    expect(baselineRepair(text(decodeWithDroppedShift('CALL 555-1234 GA', 1)))).toBe('CALL 555-1234 GA');
  });

  it('undoes a lost FIGS on a lone digit before PM', () => {
    // With unshift on space, a lost LTRS after a space heals itself; a lost FIGS does not.
    const raw = text(decodeWithDroppedShift('AT 3 PM TODAY', 1));
    expect(raw).toBe('AT E PM TODAY');
    expect(baselineRepair(raw)).toBe('AT 3 PM TODAY');
  });

  it('a lost LTRS after a space no longer garbles anything (decision 20)', () => {
    expect(text(decodeWithDroppedShift('CAN I MOVE MY 3 PM VISIT TO 4 PM GA', 2))).toBe('CAN I MOVE MY 3 PM VISIT TO 4 PM GA');
  });

  it('repairs numbers from a sender that does not unshift on space', () => {
    expect(baselineRepair(text(decodeNoUnshiftSender('THE CODE IS 12 34 56 GA')))).toBe('THE CODE IS 12 34 56 GA');
    expect(baselineRepair(text(decodeNoUnshiftSender('CALL 555 0142 GA')))).toBe('CALL 555 0142 GA');
  });

  it('keeps words after numbers', () => {
    expect(baselineRepair('AT 3 PM VISIT TO 4 PM GA')).toBe('AT 3 PM VISIT TO 4 PM GA');
    expect(baselineRepair('I PAID $25 LAST WEEK GA')).toBe('I PAID $25 LAST WEEK GA');
  });

  it('fixes one dropped letter when exactly one word is that close', () => {
    expect(baselineRepair('PLEASE CALL ME TOMOROW')).toBe('PLEASE CALL ME TOMORROW');
  });

  it('leaves numbers and known words alone', () => {
    expect(baselineRepair('MY APT IS 4B AT 5:30 GA')).toBe('MY APT IS 4B AT 5:30 GA');
  });
});

describe('protocol', () => {
  const good = { mode: 'assistant', task: 'reply', history: [], turn: { raw: 'HI', confidence: [1, 0.5], candidates: [] } };
  it('accepts a valid request and rejects bad fields with a reason', () => {
    expect(validateRequest(good).ok).toBe(true);
    expect(validateRequest({ ...good, mode: 'x' })).toMatchObject({ ok: false });
    expect(validateRequest({ ...good, turn: { ...good.turn, confidence: [1] } })).toMatchObject({ ok: false });
    expect(validateRequest({ ...good, turn: { ...good.turn, raw: 'X'.repeat(601), confidence: Array(601).fill(1) } })).toMatchObject({ ok: false });
    expect(validateRequest({ ...good, task: 'rewrite' })).toMatchObject({ ok: false });
    expect(validateRequest([])).toMatchObject({ ok: false });
  });
  it('SSE format and parse round trip, across chunk boundaries', () => {
    const events: MediumEvent[] = [
      { event: 'repaired', data: { text: 'HELLO\nTHERE' } },
      { event: 'token', data: { text: 'HI' } },
      { event: 'done', data: { reply: 'HI GA', stop: false } },
    ];
    const wire = events.map(formatSse).join('');
    const p = new SseParser();
    const got: MediumEvent[] = [];
    for (let i = 0; i < wire.length; i += 7) got.push(...p.push(wire.slice(i, i + 7)));
    expect(got).toEqual(events);
  });
});
