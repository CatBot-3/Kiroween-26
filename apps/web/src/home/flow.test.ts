import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, textToCodes } from '@ghostline/modem';
import { buildFlow, CHARS_PER_SECOND, codeAt, sentText } from './flow.ts';

describe('buildFlow (site-flow SF-4)', () => {
  it('HELLO GA: one LTRS shift, then a code per character', () => {
    const f = buildFlow('HELLO GA');
    expect(f.codes.map((c) => c.label)).toEqual(['LTRS', 'H', 'E', 'L', 'L', 'O', ' ', 'G', 'A']);
    expect(f.codes[0]).toMatchObject({ kind: 'LTRS', code: LTRS, char: 0 });
    expect(f.chars[0].codes).toEqual([0, 1]);
    expect(f.dropped).toEqual([]);
  });
  it('shows letters and figures shifts', () => {
    const f = buildFlow('AT 3PM');
    expect(f.codes.map((c) => c.label)).toEqual(['LTRS', 'A', 'T', ' ', 'FIGS', '3', 'LTRS', 'P', 'M']);
    expect(f.codes.filter((c) => c.code === FIGS)).toHaveLength(1);
  });
  it('lower case is sent as upper case; characters with no code are dropped and listed', () => {
    const f = buildFlow('hi ☺ é!');
    expect(f.chars.map((c) => c.sent)).toEqual(['H', 'I', ' ', '', ' ', 'E', '!']);
    expect(f.dropped).toEqual(['☺']);
    expect(f.chars[3].codes).toEqual([]);
  });
  it('5 data bits in sending order, bit 1 first', () => {
    const f = buildFlow('E');
    // E is 00001 in ITA2 (bit 1 set).
    expect(f.codes[1].bits).toEqual([1, 0, 0, 0, 0]);
  });
  it('codes follow the encoder timing: about 6 characters a second', () => {
    const f = buildFlow('HELLO GA');
    expect(CHARS_PER_SECOND).toBeGreaterThan(5.5);
    expect(CHARS_PER_SECOND).toBeLessThan(6.5);
    expect(f.codes[1].start - f.codes[0].start).toBeCloseTo(0.176, 6);
    expect(codeAt(f, 0)).toBe(-1);
    expect(codeAt(f, f.codes[3].start + 0.01)).toBe(3);
    expect(codeAt(f, f.duration + 0.1)).toBe(-1);
  });
  it('sentText is what the display shows', () => {
    const f = buildFlow('HI GA');
    expect(sentText(f, 3)).toBe('HI');
    expect(sentText(f, 99)).toBe('HI GA');
  });
  it('matches textToCodes for the whole text', () => {
    for (const s of ['HELLO GA', '12 34', 'CALL 555-0199 GA', 'A1B2C3', 'X?Y!Z']) {
      expect(buildFlow(s).codes.map((c) => c.code)).toEqual(textToCodes(s));
    }
  });
});
