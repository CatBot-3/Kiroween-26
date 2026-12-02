import { describe, expect, it } from 'vitest';
import { decodeSamples, encodeCodes, textToCodes, LTRS, FIGS, type CharEvent } from '@ghostline/modem';
import { baselineRepair, buildRepairInput } from './repair.ts';
import { SseParser, formatSse, validateRequest, type MediumEvent } from './protocol.ts';

/** Decode text whose codes had one shift code removed (a missed LTRS/FIGS). */
function decodeWithDroppedShift(text: string, dropIndex: number) {
  const codes = textToCodes(text);
  const shifts = codes.map((c, i) => (c === LTRS || c === FIGS ? i : -1)).filter((i) => i >= 0);
  const drop = shifts[dropIndex];
  const garbled = codes.filter((_, i) => i !== drop);
  const ev = decodeSamples(encodeCodes(garbled, { sampleRate: 8000 }), { sampleRate: 8000 });
  return ev.filter((e): e is CharEvent => e.kind === 'char').map((e) => ({ ch: e.char, code: e.code, shift: e.shift, confidence: e.confidence }));
}

describe('LB-8.1 buildRepairInput', () => {
  it('flags a lost LTRS (letters read as figures) and gives the exact alternate reading', () => {
    // "AT 3 PM TODAY": dropping the LTRS after "3" makes " PM TODAY" read on the figures page.
    const chars = decodeWithDroppedShift('AT 3 PM TODAY', 2);
    const input = buildRepairInput(chars);
    expect(input.raw).not.toContain('TODAY');
    expect(input.confidence).toHaveLength(input.raw.length);
    const alts = input.candidates.map((c) => c.alt).join(' ');
    expect(alts).toContain('TODAY');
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
  it('undoes a missed shift in either direction', () => {
    // Lost LTRS after "3": the decoder really produces figures for " PM TODAY".
    const lostLtrs = decodeWithDroppedShift('AT 3 PM TODAY', 2).map((c) => c.ch).join('');
    expect(lostLtrs).not.toBe('AT 3 PM TODAY');
    expect(baselineRepair(lostLtrs)).toBe('AT 3 PM TODAY');
    // Lost FIGS: "555-1234" read on the letters page.
    const lostFigs = decodeWithDroppedShift('CALL 555-1234', 1).map((c) => c.ch).join('');
    expect(lostFigs).toBe('CALL TTTAQWER');
    expect(baselineRepair(lostFigs)).toBe('CALL 555-1234');
  });
  it('repairs a garbled segment in the middle when a later shift code resynchronizes', () => {
    // LTRS after "3" lost; the sender's FIGS before "4" and LTRS before "PM GA" arrive.
    const raw = decodeWithDroppedShift('CAN I MOVE MY 3 PM VISIT TO 4 PM GA', 2).map((c) => c.ch).join('');
    expect(raw).toContain('\u0007'); // the S of VISIT arrives as BEL on the figures page
    expect(baselineRepair(raw)).toBe('CAN I MOVE MY 3 PM VISIT TO 4 PM GA');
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
