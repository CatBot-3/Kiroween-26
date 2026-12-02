import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { FIGS, LTRS, TTY_CHARSET, US_TTY_FIGURES, US_TTY_LETTERS, alternateReading, charToCode } from './index.ts';

const require = createRequire(import.meta.url);
const { US_TTY } = require('baudot/lib/baudot.js') as { US_TTY: string[][] };

describe('MC-9 character tables', () => {
  it('committed tables equal baudot.js US_TTY', () => {
    expect([...US_TTY_LETTERS]).toEqual(US_TTY[0]);
    expect([...US_TTY_FIGURES]).toEqual(US_TTY[1]);
  });

  it('shift codes are LTRS 31 and FIGS 27 on both pages', () => {
    expect(US_TTY_LETTERS[LTRS]).toBe('\u000f');
    expect(US_TTY_FIGURES[LTRS]).toBe('\u000f');
    expect(US_TTY_LETTERS[FIGS]).toBe('\u000e');
    expect(US_TTY_FIGURES[FIGS]).toBe('\u000e');
  });

  it('charset has 26 letters, 10 digits, space, newline and the US figures punctuation', () => {
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 \n-$\',!:("\')#?&./;') expect(TTY_CHARSET.has(c)).toBe(true);
    expect(TTY_CHARSET.has('\r')).toBe(false);
    expect(TTY_CHARSET.has('\u0007')).toBe(false);
    expect(TTY_CHARSET.has('@')).toBe(false);
    // Figures punctuation: - $ ' , ! : ( " ) # ? & . / ;
    expect(TTY_CHARSET.size).toBe(26 + 10 + 2 + 15);
  });

  it('space, CR and LF are on both pages; letters and figures on one', () => {
    expect(charToCode(' ')).toEqual({ code: 4, page: 'both' });
    expect(charToCode('\n')).toEqual({ code: 2, page: 'both' });
    expect(charToCode('E')).toEqual({ code: 1, page: 'LTRS' });
    expect(charToCode('3')).toEqual({ code: 1, page: 'FIGS' });
  });

  it('alternateReading maps a missed shift exactly', () => {
    expect(alternateReading(1, 'LTRS')).toBe('3');
    expect(alternateReading(1, 'FIGS')).toBe('E');
    expect(alternateReading(23, 'FIGS')).toBe('Q');
  });
});
