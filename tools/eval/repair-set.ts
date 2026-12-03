// Fixed garbled-input set for LB-3 (llm-bridge). Corruptions are applied to the
// Baudot code stream and read back with our decoder's shift logic, so they look
// exactly like what the decoder produces: a lost LTRS/FIGS code, a dropped
// character, a single flipped bit, or a sender that does not unshift on space
// (numbers separated by spaces with one FIGS). Deterministic (seeded).
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '../../packages/modem/src/index.ts';
import type { RxChar } from '../../packages/medium/src/index.ts';
import { mulberry32 } from '../../packages/channel/src/index.ts';

export const CLEAN = [
  'HELLO THIS IS SAM CALLING ABOUT MY APPOINTMENT GA',
  'CAN I MOVE IT TO 3 PM ON FRIDAY GA',
  'MY NUMBER IS 555-0142 PLEASE CALL BACK GA',
  'THE HEAT IS OUT IN APT 4B SINCE 7 AM GA',
  'WHAT TIME DOES THE LIBRARY OPEN TOMORROW Q GA',
  'I NEED TO REFILL MY PRESCRIPTION GA',
  'IS THE OFFICE OPEN ON SATURDAY GA',
  'THANK YOU FOR YOUR HELP BYE SK',
  'MY CARD NUMBER ENDS IN 4417 GA',
  'THE PACKAGE CAME YESTERDAY BUT IT IS BROKEN GA',
  'PLEASE SEND ME THE BILL BY EMAIL GA',
  'I WILL BE THERE AT 10:30 GA',
  'CAN YOU TELL MY SON TO CALL ME GA',
  'THE ELEVATOR IS NOT WORKING AGAIN GA',
  'HOW MUCH IS THE FEE FOR A NEW CARD GA',
  'I PAID $25 LAST WEEK GA',
  'MY NAME IS ALEX AND I LIVE ON MAIN STREET GA',
  'IS THERE A BUS FROM THE STATION GA',
  'I HAVE A QUESTION ABOUT MY ACCOUNT GA',
  'OK THAT SOUNDS GOOD SEE YOU THEN SK',
  'THE LANDLORD SAID HE WILL FIX THE LEAK GA',
  'I AM CALLING FOR MY MOTHER GA',
  'WE NEED A RIDE ON MONDAY AT 9 AM GA',
  'PLEASE HOLD MY BOOK UNTIL FRIDAY GA',
  'I DID NOT GET THE LETTER GA',
] as const;

/** Numbers with spaces, sent by a TTY that does not repeat FIGS after a space. */
export const SPACED_NUMBERS = [
  'MY NUMBER IS 555 0142 GA',
  'THE CODE IS 12 34 56 GA',
  'CALL ME AT 555 867 5309 GA',
  'ROOM 4 12 PLEASE GA',
  'THE DATES ARE 12 04 AND 12 05 GA',
  'MY ZIP IS 10 001 GA',
] as const;

export type GarbleKind = 'lost-shift' | 'drop' | 'bitflip' | 'no-unshift-sender';
export interface RepairCase {
  clean: string;
  garbled: string;
  kind: GarbleKind;
  /** Received characters with real code and page from the corruption step (synthetic confidence). */
  chars?: RxChar[];
}

/** Confidence given to every synthetic character. It is a placeholder, not a measured browser value. */
export const SYNTHETIC_CONFIDENCE = 0.9;

/**
 * What our decoder prints for a code stream, with the code and page of each character:
 * starts in LTRS, shift codes switch pages, and a space returns to LTRS (unshift on space,
 * decision 17). Confidence is synthetic.
 */
export function receiveChars(codes: number[]): RxChar[] {
  let shift: Shift = 'LTRS';
  const out: RxChar[] = [];
  for (const c of codes) {
    if (c === LTRS) shift = 'LTRS';
    else if (c === FIGS) shift = 'FIGS';
    else {
      const ch = codeToChar(c, shift);
      const page = shift;
      if (c === 4) shift = 'LTRS';
      if (ch === '\r' || ch === '\u0000') continue; // BEL is kept: it is the figures twin of S
      out.push({ ch, code: c, shift: page, confidence: SYNTHETIC_CONFIDENCE });
    }
  }
  return out;
}

export const receive = (codes: number[]): string => receiveChars(codes).map((c) => c.ch).join('');

export function buildRepairSet(seed = 2026): RepairCase[] {
  const rng = mulberry32(seed);
  const pick = (n: number) => Math.floor(rng() * n);
  const cases: RepairCase[] = [];
  for (const clean of CLEAN) {
    const codes = textToCodes(clean);
    for (const kind of ['lost-shift', 'drop', 'bitflip'] as const) {
      const c = [...codes];
      if (kind === 'lost-shift') {
        const shifts = c.map((x, i) => (i > 0 && (x === LTRS || x === FIGS) ? i : -1)).filter((i) => i >= 0);
        if (!shifts.length) continue; // letters-only sentence: no shift to lose
        c.splice(shifts[pick(shifts.length)], 1);
      } else {
        const chars = c.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
        const at = chars[pick(chars.length)];
        if (kind === 'drop') c.splice(at, 1);
        else c[at] ^= 1 << pick(5);
      }
      const chars = receiveChars(c);
      const garbled = chars.map((x) => x.ch).join('');
      if (garbled !== clean) cases.push({ clean, garbled, kind, chars });
    }
  }
  for (const clean of SPACED_NUMBERS) {
    const chars = receiveChars(textToCodes(clean, { unshiftOnSpace: false }));
    const garbled = chars.map((x) => x.ch).join('');
    if (garbled !== clean) cases.push({ clean, garbled, kind: 'no-unshift-sender', chars });
  }
  return cases;
}
