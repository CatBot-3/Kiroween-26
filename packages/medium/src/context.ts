import { WORDS } from './words.ts';
import type { RankContext, ReconsiderContext } from './physical.ts';

/**
 * Opt-in contextual ranker for physicalRepair (LB-3 experiment; not wired into any published path).
 *
 * It is a generic English prior, not a learned model and not a list of test sentences:
 *   - word classes for the small closed sets (articles, subject and object pronouns, auxiliaries,
 *     prepositions, conjunctions, question words) and which class may follow which,
 *   - a short list of everyday collocations, and calendar words (days, months, clock times),
 *   - the physical odds from physicalRepair (a flipped bit is 5x less likely than a deleted code).
 * It sees only the neighbouring tokens as received or already repaired. It never sees the clean
 * text, how the damage was made, or any expected answer.
 *
 * Conservative by construction. It names a word only when the best reading beats the next one by
 * RANK_MARGIN. To replace a word that is already valid it needs RECONSIDER_MARGIN more evidence
 * than the word as received, so a clean sentence is left alone. Weak or tied evidence returns
 * null, and the token stays as received.
 */
export const RANK_MARGIN = 2;
export const RECONSIDER_MARGIN = 3;

type Cls = 'DET' | 'SUBJ' | 'OBJ' | 'FIN' | 'BARE' | 'PREP' | 'PREPS' | 'CONJ' | 'WH' | 'NOT' | 'NUM' | 'END' | 'START' | 'X' | 'U';

const set = (s: string) => new Set(s.split(' '));
const DET = set('THE A AN MY YOUR OUR HIS THEIR ITS');
const SUBJ = set('I YOU HE SHE WE THEY IT');
const OBJ = set('ME HIM US THEM');
const FIN = set('WILL CAN COULD WOULD SHOULD MUST MAY MIGHT IS ARE WAS WERE AM DID DOES HAS HAD');
const BARE = set('BE DO HAVE');
// Prepositions that cannot take a bare subject pronoun, and the ones that can (AFTER I called).
const PREP = set('IN ON AT TO FOR FROM OF WITH BY ABOUT NEAR INTO OVER UNDER THROUGH WITHOUT');
const PREPS = set('AFTER BEFORE UNTIL SINCE');
const CONJ = set('AND BUT OR SO BECAUSE IF WHILE THAN');
const WH = set('WHAT WHERE WHEN WHO WHY HOW WHICH');

const DAYS = set('MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY');
const MONTHS = set('JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER');
const DAYPARTS = set('MORNING AFTERNOON EVENING NIGHT NOON TODAY TOMORROW TONIGHT YESTERDAY');

const COLLOCATIONS: ReadonlySet<string> = new Set(
  [
    'THANK YOU', 'THANKS FOR', 'SEE YOU', 'SEE ME', 'LET ME', 'LET US', 'CALL ME', 'CALL YOU', 'CALL BACK', 'TELL ME',
    'TELL YOU', 'TAKE CARE', 'LOOK FOR', 'WAIT FOR', 'LOOK AT', 'TALK TO', 'HEAR FROM', 'HEAR YOU', 'HEAR ME', 'COME TO',
    'GO TO', 'BACK TO', 'UP TO', 'GOOD MORNING', 'GOOD AFTERNOON', 'GOOD EVENING', 'GOOD NIGHT', 'HAPPY BIRTHDAY',
    'NEXT WEEK', 'LAST WEEK', 'NEXT MONTH', 'LAST MONTH', 'NEXT YEAR', 'LAST YEAR', 'THIS MORNING', 'THIS WEEK',
    'THIS AFTERNOON', 'EVERY DAY', 'PHONE NUMBER', 'CREDIT CARD', 'EMAIL ADDRESS', 'LAST NAME', 'FIRST NAME', 'HOW MUCH',
    'HOW MANY', 'HOW LONG', 'SOUNDS GOOD', 'SAME TIME', 'A LOT', 'A LITTLE', 'A FEW', 'OF COURSE', 'RIGHT NOW', 'SOON AS',
    'MAKE SURE', 'FIND OUT', 'PICK UP', 'WAKE UP', 'OPEN UP', 'COME BACK', 'GO BACK', 'CALL BACK', 'WANT TO', 'NEED TO',
    'HAVE TO', 'GOING TO', 'ABLE TO', 'HOPE TO', 'TRY TO', 'AM PM', 'DID NOT', 'DOES NOT', 'DO NOT', 'WILL NOT', 'CAN NOT',
    'IS NOT', 'ARE NOT', 'WAS NOT', 'HAS NOT', 'HAVE NOT', 'COULD NOT', 'WOULD NOT', 'SHOULD NOT', 'THANK GOD',
    'PLEASE CALL', 'PLEASE SEND', 'PLEASE TELL', 'PLEASE HOLD', 'PLEASE WAIT', 'PLEASE CHECK', 'PLEASE LET', 'ONE MORE',
    'NO PROBLEM', 'NO ONE', 'NOT SURE', 'SO MUCH', 'VERY MUCH', 'VERY GOOD', 'TOO MUCH', 'MY NAME', 'YOUR NAME',
  ].map((s) => s.replace(' ', '|')),
);

const NUMBERISH = /^[0-9$#.,:\/()\-]+$/;
const isNum = (t: string) => NUMBERISH.test(t) && /[0-9]/.test(t);

function cls(t: string | undefined): Cls {
  if (t === undefined || t === '') return 'START';
  if (t === 'GA' || t === 'SK') return 'END';
  if (isNum(t)) return 'NUM';
  if (t === 'NOT') return 'NOT';
  if (DET.has(t)) return 'DET';
  if (SUBJ.has(t)) return 'SUBJ';
  if (OBJ.has(t)) return 'OBJ';
  if (FIN.has(t)) return 'FIN';
  if (BARE.has(t)) return 'BARE';
  if (PREP.has(t)) return 'PREP';
  if (PREPS.has(t)) return 'PREPS';
  if (CONJ.has(t)) return 'CONJ';
  if (WH.has(t)) return 'WH';
  return WORDS.has(t) || (t.length > 3 && t.endsWith('S') && WORDS.has(t.slice(0, -1))) ? 'X' : 'U';
}

/** How well `b` follows `a`: +2 collocation, +1 fits, 0 unknown or neutral, -2 does not fit. */
export function pairScore(a: string | undefined, b: string | undefined): number {
  if (a !== undefined && b !== undefined) {
    if (COLLOCATIONS.has(a + '|' + b)) return 2;
    if (a === 'ON' && DAYS.has(b)) return 2;
    if (a === 'IN' && (MONTHS.has(b) || b === 'THE')) return b === 'THE' ? 1 : 2;
    if ((a === 'AT' || a === 'TONIGHT') && DAYPARTS.has(b)) return 2;
    if ((a === 'THIS' || a === 'EVERY' || a === 'GOOD' || a === 'LAST' || a === 'NEXT') && DAYPARTS.has(b)) return 2;
    if (DAYS.has(a) && DAYPARTS.has(b)) return 1;
  }
  const x = cls(a);
  const y = cls(b);
  if (x === 'U' || y === 'U') return 0;
  const bad = -2;
  switch (x) {
    case 'DET':
      return y === 'X' ? 1 : y === 'NUM' ? 0 : y === 'START' ? 0 : bad;
    case 'SUBJ':
      return y === 'FIN' || y === 'BARE' ? 1 : y === 'X' || y === 'NOT' ? 0 : y === 'CONJ' || y === 'START' ? 0 : bad;
    case 'OBJ':
      return y === 'DET' || y === 'SUBJ' ? bad : 0;
    case 'FIN':
      return y === 'SUBJ' ? 1 : y === 'FIN' || y === 'CONJ' || y === 'END' ? bad : 0;
    case 'BARE':
      return y === 'END' || y === 'CONJ' ? bad : 0;
    case 'PREP':
      return y === 'DET' || y === 'OBJ' || y === 'NUM' ? 1 : y === 'X' ? 0 : y === 'BARE' ? 0 : bad;
    case 'PREPS':
      return y === 'DET' || y === 'OBJ' || y === 'NUM' || y === 'SUBJ' ? 1 : y === 'X' ? 0 : y === 'END' || y === 'FIN' || y === 'CONJ' ? bad : 0;
    case 'CONJ':
      return y === 'SUBJ' || y === 'DET' ? 1 : y === 'FIN' || y === 'CONJ' || y === 'END' ? bad : 0;
    case 'WH':
      return y === 'FIN' || y === 'SUBJ' || y === 'DET' ? 1 : y === 'END' ? bad : 0;
    default:
      return 0;
  }
}

const last = (s: string) => s.split(' ').filter(Boolean).pop();
const first = (s: string) => s.split(' ').find(Boolean);

/** Context fit of `w` between its neighbours (higher is better). */
export function contextScore(before: string, w: string, after: string): number {
  const prev = last(before);
  const next = first(after);
  // A subject pronoun followed by a number or the end of the sentence does not read.
  let s = pairScore(prev, w) + pairScore(w, next);
  if (SUBJ.has(w) && (cls(next) === 'NUM' || cls(next) === 'END')) s -= 2;
  return s;
}

const log2 = (x: number) => Math.log(x) / Math.LN2;

function pickBest(ctx: { candidates: string[]; weights: number[]; before: string; after: string }, floor: number, current?: number): string | null {
  const scored = ctx.candidates
    .map((w, i) => ({ w, s: contextScore(ctx.before, w, ctx.after) + log2(ctx.weights[i] ?? 1) }))
    .sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  const top = scored[0];
  const second = scored[1]?.s ?? -Infinity;
  if (top.s < floor) return null;
  if (top.s - second < RANK_MARGIN) return null;
  if (current !== undefined && top.s - current < RECONSIDER_MARGIN) return null;
  return top.w;
}

/** Choose among code-valid candidates for a token the physical odds could not decide. */
export function contextRank(ctx: RankContext): string | null {
  // Some real context evidence must favour the winner; physical odds alone already failed to decide.
  return pickBest({ ...ctx, weights: ctx.weights ?? ctx.candidates.map(() => 1) }, 1);
}

/** Decide whether a word that is already valid (or a lone letter) is a deleted-letter casualty. */
export function contextReconsider(ctx: ReconsiderContext): string | null {
  const current = contextScore(ctx.before, ctx.token, ctx.after);
  return pickBest({ ...ctx, weights: ctx.weights }, 1, current);
}

export function contextRanker() {
  return { rank: contextRank, reconsider: contextReconsider };
}
