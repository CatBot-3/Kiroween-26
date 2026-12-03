// LB-3 independent evaluation fixture ("fresh" set). Ordinary new TTY sentences that are not in
// the fixed corpora of repair-set.ts, with deterministic Baudot corruptions (a dropped code, a
// flipped bit), plus clean controls (names, times, phone numbers, GA/SK) that must come back
// unchanged. It exists to measure the opt-in contextual ranker on text nobody tuned against.
//
// LOCKED: the generated cases are committed in repair-fresh.golden.json and a test fails if they
// change. Do not edit sentences, seed or generator to fit a candidate. To add data, make a new set.
import { FIGS, LTRS, textToCodes } from '../../packages/modem/src/index.ts';
import { mulberry32 } from '../../packages/channel/src/index.ts';
import { receiveChars } from './repair-set.ts';
import type { RxChar } from '../../packages/medium/src/index.ts';

export const FRESH_SEED = 4242;
/** Corruption draws per sentence and kind. */
export const FRESH_DRAWS = 2;

export const FRESH_CLEAN = [
  'GOOD MORNING THIS IS MARIA FROM THE CLINIC GA',
  'YOUR TEST RESULTS ARE READY FOR PICKUP GA',
  'CAN YOU CALL ME BACK AFTER LUNCH GA',
  'THE BUS WAS LATE SO I MISSED THE MEETING GA',
  'WE ARE OPEN FROM 9 AM UNTIL 5 PM TODAY GA',
  'PLEASE CHECK YOUR EMAIL FOR THE FORM GA',
  'MY DAUGHTER HAS A FEVER AND CANNOT COME TO SCHOOL GA',
  'I WANT TO CANCEL MY ORDER AND GET A REFUND GA',
  'THE WATER HAS BEEN OFF SINCE THIS MORNING GA',
  'WHAT IS YOUR ADDRESS AND PHONE NUMBER GA',
  'I WILL PICK UP THE KEYS ON WEDNESDAY GA',
  'DO YOU HAVE ANY OPEN TIMES NEXT WEEK GA',
  'THANK YOU SO MUCH I WILL SEE YOU SOON SK',
  'THE DOCTOR WANTS TO SEE ME AGAIN IN JUNE GA',
  'SORRY I DID NOT HEAR THE PHONE RING GA',
  'WHERE SHOULD WE MEET FOR DINNER TONIGHT GA',
  'MY BROTHER LIVES IN A SMALL TOWN NEAR THE RIVER GA',
  'THE STORE CLOSES AT 6 PM ON SUNDAY GA',
  'I FORGOT MY PASSWORD AND NEED A NEW ONE GA',
  'HOW LONG WILL THE REPAIR TAKE GA',
  'PLEASE TELL THE MANAGER I CALLED TWICE GA',
  'THE CLASS STARTS AT 7:15 TONIGHT GA',
  'HI THIS IS JOHN CAN YOU HEAR ME GA',
  'WE WILL ARRIVE ON THE TRAIN AT NOON GA',
  'MY WIFE AND I WANT TO BOOK A ROOM GA',
  'CALL ME AT 555-0187 AFTER 6 PM GA',
  'DOES THE PHARMACY DELIVER TO MY HOUSE GA',
  'THE NURSE SAID TO TAKE THE MEDICINE TWICE A DAY GA',
  'I AM LOOKING FOR A JOB IN THE CITY GA',
  'OK I WILL WAIT HERE FOR YOU SK',
  'PLEASE SPELL YOUR LAST NAME FOR ME GA',
  'THE PRICE WENT UP SINCE LAST MONTH GA',
] as const;

/** Sent and received unchanged: names, times, phone numbers, GA and SK must survive repair. */
export const FRESH_CONTROLS = [
  'THIS IS ANNA SMITH CALLING FROM BOSTON GA',
  'MEET ME AT 4:45 PM GA',
  'MY PHONE IS 555-0123 GA',
  'GOODBYE FOR NOW SK',
  'ROBERT AND LINDA ARE HOME GA',
  'THE CALL STARTS AT 11:05 AM GA',
  'DIAL 555-0166 THEN WAIT GA',
  'OK THANKS SEE YOU SK',
  'HI THIS IS DAVID GA',
  'MR PATEL CAN COME AT 2 PM GA',
  'THE TICKET COST $40 GA',
  'YES THAT IS CORRECT GA',
] as const;

export type FreshKind = 'drop' | 'bitflip' | 'clean';
export interface FreshCase {
  clean: string;
  garbled: string;
  kind: FreshKind;
  chars: RxChar[];
}

export function buildFreshSet(): FreshCase[] {
  const rng = mulberry32(FRESH_SEED);
  const pick = (n: number) => Math.floor(rng() * n);
  const cases: FreshCase[] = [];
  for (const clean of FRESH_CLEAN) {
    const seen = new Set<string>();
    for (const kind of ['drop', 'bitflip'] as const) {
      for (let d = 0; d < FRESH_DRAWS; d++) {
        const c = textToCodes(clean);
        const at = (() => {
          const idx = c.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
          return idx[pick(idx.length)];
        })();
        if (kind === 'drop') c.splice(at, 1);
        else c[at] ^= 1 << pick(5);
        const chars = receiveChars(c);
        const garbled = chars.map((x) => x.ch).join('');
        if (garbled === clean || seen.has(garbled)) continue;
        seen.add(garbled);
        cases.push({ clean, garbled, kind, chars });
      }
    }
  }
  for (const clean of FRESH_CONTROLS) {
    const chars = receiveChars(textToCodes(clean));
    cases.push({ clean, garbled: chars.map((x) => x.ch).join(''), kind: 'clean', chars });
  }
  return cases;
}
