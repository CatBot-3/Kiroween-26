import { alternateReading, type Shift } from '@ghostline/modem';
import { editDistance, swapShift } from './safety.ts';
import { WORDS } from './words.ts';

/** One received character as the repair layer needs it. */
export interface RxChar {
  ch: string;
  code: number;
  shift: Shift;
  confidence: number;
}

export interface RepairCandidate {
  start: number;
  end: number;
  /** The same codes read on the other page (exact inverse of a missed shift). */
  alt: string;
}

export interface RepairInput {
  raw: string;
  confidence: number[];
  candidates: RepairCandidate[];
}

export const LOW_CONFIDENCE = 0.5;

const NUMBERISH = /^[0-9$#.,:\/()'"\-]+$/;
const isNumberLike = (t: string) => NUMBERISH.test(t) && (t.match(/[0-9]/g) ?? []).length * 2 >= t.length;

/**
 * Build what the model receives (LB-8.1): raw text, per-character confidence,
 * and alternate-shift readings of suspicious spans: runs of low confidence, and
 * figures runs that are not number-like (the usual sign of a lost LTRS).
 */
export function buildRepairInput(chars: readonly RxChar[]): RepairInput {
  const raw = chars.map((c) => c.ch).join('');
  const confidence = chars.map((c) => Math.round(c.confidence * 100) / 100);
  const suspicious = chars.map((c) => c.confidence < LOW_CONFIDENCE);
  // Figures tokens that do not look like numbers.
  let i = 0;
  let prevNumber = false;
  while (i < chars.length) {
    if (chars[i].ch === ' ' || chars[i].ch === '\n') {
      if (chars[i].ch === '\n') prevNumber = false;
      i++;
      continue;
    }
    let j = i;
    while (j < chars.length && chars[j].ch !== ' ' && chars[j].ch !== '\n') j++;
    const tok = raw.slice(i, j);
    const figs = chars.slice(i, j).every((c) => c.shift === 'FIGS');
    // Figures that are not number-like, or whose letters reading is a word ("0." = "PM"),
    // are the usual sign of a lost LTRS.
    if (figs && (!isNumberLike(tok) || WORDS.has(swapShift(tok).replace(/[.,?!]+$/, '')))) for (let k = i; k < j; k++) suspicious[k] = true;
    // A sender that does not unshift on space sends "12 34" with one FIGS; our decoder
    // unshifts (decision 20) and reads "12 ER". Flag a letters token that follows a
    // number, is not a word, and reads as a number on the figures page.
    // A lost FIGS does the same to a whole number ("555-1234" read as "TTTAQWER").
    const letters = chars.slice(i, j).every((c) => c.shift === 'LTRS');
    if (letters && (prevNumber || tok.length >= 3) && !known(tok) && isNumberLike(swapShift(tok))) for (let k = i; k < j; k++) suspicious[k] = true;
    prevNumber = (figs && isNumberLike(tok)) || (suspicious[i] && isNumberLike(swapShift(tok)));
    i = j;
  }
  const candidates: RepairCandidate[] = [];
  for (let s = 0; s < chars.length; ) {
    if (!suspicious[s]) {
      s++;
      continue;
    }
    let e = s;
    while (e < chars.length && suspicious[e]) e++;
    const alt = chars
      .slice(s, e)
      .map((c) => (c.ch === ' ' || c.ch === '\n' ? c.ch : alternateReading(c.code, c.shift)))
      .join('')
      .replace(/[\x00-\x1f]/g, '?');
    candidates.push({ start: s, end: e, alt });
    s = e;
  }
  return { raw, confidence, candidates };
}

/** A known word, allowing a plural S. */
const known = (w: string) => WORDS.has(w) || (w.length > 3 && w.endsWith('S') && WORDS.has(w.slice(0, -1)));

/** Words one edit away (length >= 3). */
function nearWords(tok: string): string[] {
  const out: string[] = [];
  for (const w of WORDS) {
    if (Math.abs(w.length - tok.length) > 1 || w.length < 3) continue;
    if (editDistance(tok, w, 1) <= 1) out.push(w);
  }
  return out;
}

/**
 * The one word a garbled token most likely was. A dropped character (word one
 * longer) is preferred over a substitution (same length); ambiguity gives null.
 */
function nearestWord(tok: string): string | null {
  const near = nearWords(tok);
  const longer = near.filter((w) => w.length === tok.length + 1);
  if (longer.length === 1) return longer[0];
  if (longer.length > 1) return null;
  const same = near.filter((w) => w.length === tok.length);
  return same.length === 1 ? same[0] : null;
}


/** Strict number shapes: 42, 5:30, 12/04, 555-0199, $2.50, #88213, (7), 4B is not one. */
const STRICT_NUMBER = /^[($#]?\d+([.,:\/-]\d+)*[)]?[.,?!]?$/;
const numberScore = (t: string) => {
  if (!STRICT_NUMBER.test(t)) return 0;
  const digits = (t.match(/\d/g) ?? []).length;
  return digits >= 2 ? 1 : /[.,?!]$/.test(t) ? 0.25 : 0.5; // "0." is weak: it is also "PM"
};
const wordScore = (t: string) => {
  const w = t.replace(/[.,?!:;]+$/, '');
  return known(w) ? 1 : w.length >= 3 && nearWords(w).length ? 0.75 : 0;
};
const isLettersTok = (t: string) => /^[A-Z]+[.,?!:;]*$/.test(t);
// \u0007 (BEL) is the figures-page twin of S.
const isFiguresTok = (t: string) => /^[0-9\-$',!:(")#?&./;\u0007]+$/.test(t);

/** Read a token on the other page, keeping trailing sentence marks of a letters token. */
function swapToken(t: string, toLetters: boolean): string {
  if (toLetters) return swapShift(t).replace(/\s/g, '');
  const m = t.match(/^([A-Z]+)([.,?!:;]*)$/);
  return m ? swapShift(m[1]) + m[2] : swapShift(t);
}

function fixWord(t: string): string {
  const m = t.match(/^([A-Z]+)([.,?!:;]*)$/);
  if (!m || known(m[1])) return t;
  const near = nearestWord(m[1]);
  return near ? near + m[2] : t;
}

/**
 * A lost shift code garbles every following character until the next shift code.
 * For a run of tokens on one page, find the split point k: tokens before k are
 * read as sent, tokens from k on are read on the other page. Pick the k with the
 * best score (known words on the letters side, number shapes on the figures side).
 * Ties keep the text as sent.
 */
function repairRun(run: string[], figures: boolean): string[] {
  const keepScore = (t: string) => (figures ? numberScore(t) : wordScore(t));
  // A letters token is only read as figures when it is not a word or near-word. A solid
  // number that is also a word on the other page (59 = TO) only nets zero, so it is swapped
  // only when it extends a segment that already gains (ties extend the segment).
  const swapScore = (t: string) =>
    figures
      ? // A single digit read as a one-letter word (7 = U, 8 = I) is weak evidence.
        wordScore(swapToken(t, true)) * (t.replace(/[.,?!]+$/, '').length === 1 ? 0.25 : 1)
      : // Letters read as a number: only longer tokens with no word nearby (TTTAQWER = 555-1234).
        wordScore(t) === 0 && t.length >= 3 ? numberScore(swapToken(t, false)) : 0;
  // The garbled part is a segment [k, m): it starts where a shift code was lost and
  // ends where the sender's next shift code put the receiver back in step.
  const keep: number[] = run.map(keepScore);
  const swap: number[] = run.map(swapScore);
  const base = keep.reduce((a: number, b: number) => a + b, 0);
  let best: [number, number] = [0, 0];
  let bestScore = base;
  for (let k = 0; k < run.length; k++) {
    let s = base;
    for (let m = k + 1; m <= run.length; m++) {
      s += swap[m - 1] - keep[m - 1];
      const extends_ = Math.abs(s - bestScore) < 1e-9 && bestScore > base && k === best[0] && m > best[1];
      if (s > bestScore + 1e-9 || extends_) {
        bestScore = s;
        best = [k, m];
      }
    }
  }
  return run.map((t, i) => {
    if (i < best[0] || i >= best[1]) return figures ? t : fixWord(t);
    const sw = swapToken(t, figures);
    return figures ? fixWord(sw) : sw;
  });
}

/**
 * Deterministic offline repair (no model). Used by the mock provider, the safety
 * check and the LB-3 eval baseline. Undoes a missed shift over a run of tokens,
 * then fixes one dropped or wrong letter when exactly one known word is that close.
 */
export function baselineRepair(raw: string): string {
  // First the no-unshift sender case, so the word fixer below cannot turn "ER" into "HER".
  const parts = fixNoUnshiftSender(raw.split(/( +|\n)/));
  const out = [...parts];
  let i = 0;
  while (i < parts.length) {
    const p = parts[i];
    if (!p || /^( +|\n)$/.test(p)) {
      i++;
      continue;
    }
    const figures = isFiguresTok(p);
    const letters = isLettersTok(p);
    if (!figures && !letters) {
      i++;
      continue; // mixed token: leave it
    }
    // Collect the run of same-page tokens (skipping separators).
    const idx: number[] = [];
    let j = i;
    while (j < parts.length) {
      const q = parts[j];
      if (!q || /^( +|\n)$/.test(q)) {
        j++;
        continue;
      }
      if (figures ? isFiguresTok(q) : isLettersTok(q) && !isFiguresTok(q)) {
        idx.push(j);
        j++;
      } else break;
    }
    const fixed = repairRun(idx.map((k) => parts[k]), figures);
    idx.forEach((k, n) => (out[k] = fixed[n]));
    i = j;
  }
  return fixTurnEnd(fixTimes(out)).join('');
}

/**
 * Sender that does not unshift on space: "12 34 56" arrives as "12 ER TY" because our
 * decoder returns to letters after each space (decision 20). After a number, a letters
 * token that is not a word and reads as a strict number on the figures page is that number.
 * Chains: each repaired number makes the next token a candidate too.
 */
function fixNoUnshiftSender(parts: string[]): string[] {
  const idx = wordIdx(parts);
  for (let n = 1; n < idx.length; n++) {
    const prev = parts[idx[n - 1]];
    const t = parts[idx[n]];
    if (parts.slice(idx[n - 1] + 1, idx[n]).some((p) => p.includes('\n'))) continue;
    if (!STRICT_NUMBER.test(prev) || !/^[A-Z]+$/.test(t) || known(t)) continue;
    // Two letters after a number that are not a word are almost always digits ("12 ER");
    // longer tokens must also have no word one edit away.
    if (t.length > 2 && nearWords(t).length) continue;
    const fig = swapShift(t);
    if (STRICT_NUMBER.test(fig)) parts[idx[n]] = fig;
  }
  return parts;
}

const wordIdx = (parts: string[]) => parts.map((p, i) => (p && !/^( +|\n)$/.test(p) ? i : -1)).filter((i) => i >= 0);

/** "AT U AM" -> "AT 7 AM": a lone figures-row letter next to AT / AM / PM is a digit. */
function fixTimes(parts: string[]): string[] {
  const idx = wordIdx(parts);
  idx.forEach((k, n) => {
    const t = parts[k];
    if (!/^[QWERTYUOP]$/.test(t)) return; // not I: it is a word
    const prev = parts[idx[n - 1]] ?? '';
    const next = parts[idx[n + 1]] ?? '';
    if (prev === 'AT' || next === 'AM' || next === 'PM') parts[k] = swapShift(t);
  });
  return parts;
}

/** A damaged last word that is one edit from GA or SK is the turn-end token. */
function fixTurnEnd(parts: string[]): string[] {
  const idx = wordIdx(parts);
  const last = idx[idx.length - 1];
  if (last === undefined) return parts;
  const t = parts[last].replace(/[\x00-\x1f]/g, '');
  if (t === 'GA' || t === 'SK' || t.length > 2 || WORDS.has(t) && t !== 'A') return parts;
  const ga = editDistance(t, 'GA', 1) <= 1;
  const sk = editDistance(t, 'SK', 1) <= 1;
  if (ga !== sk) parts[last] = ga ? 'GA' : 'SK';
  // Drop a trailing newline after a repaired end token.
  return parts.filter((p, i) => !(i > last && p === '\n'));
}