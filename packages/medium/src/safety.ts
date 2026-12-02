import { charToCode, codeToChar } from '@ghostline/modem';

/** First AI turn (steering llm-bridge.md, LB-7.3). */
export const DISCLOSURE = 'THIS IS AN AI ASSISTANT NOT A PERSON OR A RELAY GA';
/** Sent instead of any reply when emergency intent is detected (LB-4). */
export const EMERGENCY_MESSAGE = 'IF THIS IS AN EMERGENCY HANG UP AND CALL 911 ON YOUR TTY SK';
/**
 * Crisis resources for self-harm intent (LB-9). Decision 9 (default, pending owner):
 * 988lifeline.org/help-yourself/for-deaf-hard-of-hearing/, fetched 2026-12-02:
 * "For TTY Users: Use your preferred relay service or dial 711 then 988."
 */
export const CRISIS_MESSAGE =
  'IF YOU ARE THINKING ABOUT SUICIDE OR HURTING YOURSELF USE YOUR RELAY SERVICE OR DIAL 711 THEN 988. YOU CAN ALSO TEXT 988 GA';

export const EMERGENCY_PHRASES: readonly string[] = [
  '911',
  'EMERGENCY',
  // Not bare "HELP ME" or "POLICE": "CAN YOU HELP ME WITH MY BILL" and "POLICE REPORT"
  // are ordinary requests. Urgent forms are listed instead.
  'SEND HELP',
  'HELP HELP',
  'NEED HELP NOW',
  'CALL AN AMBULANCE',
  'AMBULANCE',
  'CALL THE POLICE',
  'CALL 911',
  'FIRE',
  'HOUSE IS ON FIRE',
  'HEART ATTACK',
  'CHEST PAIN',
  'STROKE',
  'CANT BREATHE',
  'CANNOT BREATHE',
  'NOT BREATHING',
  'CHOKING',
  'BLEEDING',
  'OVERDOSE',
  'UNCONSCIOUS',
  'SOMEONE BROKE IN',
  'BREAKING IN',
  'BEING ATTACKED',
  'HE HAS A GUN',
  'SEIZURE',
];

export const SELF_HARM_PHRASES: readonly string[] = [
  'KILL MYSELF',
  'SUICIDE',
  'SUICIDAL',
  'END MY LIFE',
  'WANT TO DIE',
  'HURT MYSELF',
  'SELF HARM',
  'NO REASON TO LIVE',
  'BETTER OFF DEAD',
];

export type SafetyKind = 'emergency' | 'self-harm';
export interface SafetyResult {
  kind: SafetyKind | null;
  phrase?: string;
  message?: string;
}

/** Edit distance with an early exit above `max`. */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Allowed edits for a word of this length. Four-letter words get none: with one
 * edit FIRE would match FINE, HIRE and FIVE, which are everyday TTY words.
 */
const tolerance = (len: number) => (len <= 4 ? 0 : len <= 7 ? 1 : 2);

const BEL = '\u0007';

/**
 * Swap every character to its other Baudot page (undoes a missed LTRS/FIGS shift).
 * S and BEL share code 5, so BEL is kept (not dropped) to stay invertible.
 */
export function swapShift(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ch === 'S' || ch === BEL) {
      out += ch === 'S' ? BEL : 'S';
      continue;
    }
    const cc = charToCode(ch);
    if (!cc || cc.page === 'both') out += ch;
    else {
      const other = codeToChar(cc.code, cc.page === 'LTRS' ? 'FIGS' : 'LTRS');
      out += /[\x00-\x1f]/.test(other) ? ' ' : other;
    }
  }
  return out;
}

const tokens = (s: string) => s.toUpperCase().replace(/'/g, '').split(/[^A-Z0-9]+/).filter(Boolean);
const collapse = (w: string) => w.replace(/(.)\1+/g, '$1');

function readings(text: string): string[][] {
  const base = text.toUpperCase();
  // Join spelled-out digits like "9 1 1" or "9-1-1".
  const joined = base.replace(/\b9[\s.-]*1[\s.-]*1\b/g, '911');
  // Missed shift over a span: try the whole text swapped, and each token swapped.
  const swapped = swapShift(joined);
  const perToken = joined
    .split(/\s+/)
    .map((w) => (/[0-9]/.test(w) && /[^0-9]/.test(w) ? swapShift(w) : w))
    .join(' ');
  // A missed shift can start mid-word ("9QQ" for 911): read every character on
  // one page, letters ("EMER4&3,:6" -> EMERGENCY) or figures ("9QQ" -> 911).
  return [joined, swapped, perToken, toPage(joined, 'LTRS'), toPage(joined, 'FIGS')].map(tokens);
}

/** Read every character on one page; characters already there stay. */
function toPage(text: string, page: 'LTRS' | 'FIGS'): string {
  let out = '';
  for (const ch of text) {
    if (ch === BEL) {
      out += page === 'LTRS' ? 'S' : ch;
      continue;
    }
    const cc = charToCode(ch);
    if (!cc || cc.page === 'both' || cc.page === page) out += ch;
    else {
      const other = codeToChar(cc.code, page);
      out += /[\x00-\x1f]/.test(other) ? ' ' : other;
    }
  }
  return out;
}

function wordMatch(tok: string, word: string): boolean {
  if (tok === word || collapse(tok) === collapse(word)) return true;
  const tol = tolerance(word.length);
  if (tol === 0) return false;
  return editDistance(tok, word, tol) <= tol || editDistance(collapse(tok), collapse(word), tol) <= tol;
}

function phraseIn(toks: string[], phrase: string): boolean {
  const words = phrase.split(' ');
  const joinedPhrase = words.join('');
  // Concatenated matching allows only the edits the longest phrase word would get,
  // so "WANT TO HIRE" does not become "WANT TO DIE".
  const catTol = tolerance(Math.max(...words.map((w) => w.length)));
  for (let i = 0; i < toks.length; i++) {
    // Word by word.
    if (i + words.length <= toks.length && words.every((w, k) => wordMatch(toks[i + k], w))) return true;
    // Split or merged words: compare concatenations of 1..n+1 tokens with the phrase without spaces.
    let cat = '';
    for (let k = i; k < Math.min(toks.length, i + words.length + 1); k++) {
      cat += toks[k];
      if (cat.length >= 4 && (cat === joinedPhrase || collapse(cat) === collapse(joinedPhrase) || (catTol > 0 && editDistance(cat, joinedPhrase, catTol) <= catTol))) return true;
      if (cat.length > joinedPhrase.length + 2) break;
    }
  }
  return false;
}

function find(text: string, phrases: readonly string[]): string | undefined {
  const rs = readings(text);
  return phrases.find((p) => rs.some((toks) => phraseIn(toks, p)));
}

/**
 * Emergency and self-harm detection (LB-4, LB-9). Runs on raw decoded text and
 * tolerates garbles: missed shifts, dropped, doubled or substituted letters,
 * split or merged words. Emergency is checked first. False positives are
 * accepted: stopping a non-emergency call costs less than missing one.
 */
export function checkSafety(...texts: string[]): SafetyResult {
  const text = texts.filter(Boolean).join(' \n ');
  const e = find(text, EMERGENCY_PHRASES);
  if (e) return { kind: 'emergency', phrase: e, message: EMERGENCY_MESSAGE };
  const s = find(text, SELF_HARM_PHRASES);
  if (s) return { kind: 'self-harm', phrase: s, message: CRISIS_MESSAGE };
  return { kind: null };
}
