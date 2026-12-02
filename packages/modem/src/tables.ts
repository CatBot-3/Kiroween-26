import { US_TTY_FIGURES, US_TTY_LETTERS } from './tables.generated.ts';

export { US_TTY_FIGURES, US_TTY_LETTERS };

/** Baudot code that switches the receiver to the letters page. */
export const LTRS = 31;
/** Baudot code that switches the receiver to the figures page. */
export const FIGS = 27;
export const NUL = 0;
export const LF = 2;
export const SPACE = 4;
export const CR = 8;

export type Shift = 'LTRS' | 'FIGS';

/** Where a character lives: 'both' for space, CR and LF, which exist on both pages. */
export interface CharCode {
  code: number;
  page: Shift | 'both';
}

const CONTROL = new Set(['\u0000', '\u0007', '\u000e', '\u000f', '\r']);

const lookup = new Map<string, CharCode>();
for (let code = 0; code < 32; code++) {
  const l = US_TTY_LETTERS[code];
  const f = US_TTY_FIGURES[code];
  if (l === f) {
    if (!CONTROL.has(l)) lookup.set(l, { code, page: 'both' });
    continue;
  }
  if (!CONTROL.has(l)) lookup.set(l, { code, page: 'LTRS' });
  if (!CONTROL.has(f)) lookup.set(f, { code, page: 'FIGS' });
}

/**
 * Every character the encoder can send. '\n' stands for a line break (sent as CR LF).
 * NUL, BEL, CR and the shift codes are not part of the text character set.
 */
export const TTY_CHARSET: ReadonlySet<string> = new Set(lookup.keys());

/** Code and page for a TTY_CHARSET character, or undefined. */
export function charToCode(ch: string): CharCode | undefined {
  return lookup.get(ch);
}

/** Character for a code on the given page. */
export function codeToChar(code: number, shift: Shift): string {
  return (shift === 'LTRS' ? US_TTY_LETTERS : US_TTY_FIGURES)[code & 31];
}

/**
 * The same code read on the other page. A missed LTRS/FIGS shift turns every
 * character into its alternate reading, so the repair layer can invert it exactly.
 */
export function alternateReading(code: number, shift: Shift): string {
  return codeToChar(code, shift === 'LTRS' ? 'FIGS' : 'LTRS');
}
