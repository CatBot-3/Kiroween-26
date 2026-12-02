// Fixed garbled-input set for LB-3 (llm-bridge). Corruptions are applied to the
// Baudot code stream and read back with a receiver's shift logic, so they look
// exactly like what the decoder produces: a lost LTRS/FIGS code, a dropped
// character, or a single flipped bit. Deterministic (seeded).
import { FIGS, LTRS, codeToChar, textToCodes, type Shift } from '../../packages/modem/src/index.ts';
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

export type GarbleKind = 'lost-shift' | 'drop' | 'bitflip';
export interface RepairCase {
  clean: string;
  garbled: string;
  kind: GarbleKind;
}

/** What a receiver prints for a code stream (starts in LTRS; shift codes switch pages). */
export function receive(codes: number[]): string {
  let shift: Shift = 'LTRS';
  let out = '';
  for (const c of codes) {
    if (c === LTRS) shift = 'LTRS';
    else if (c === FIGS) shift = 'FIGS';
    else {
      const ch = codeToChar(c, shift);
      if (ch === '\r') continue;
      out += ch === '\u0000' ? '' : ch; // BEL is kept: it is the figures twin of S
    }
  }
  return out;
}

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
      const garbled = receive(c);
      if (garbled !== clean) cases.push({ clean, garbled, kind });
    }
  }
  return cases;
}
