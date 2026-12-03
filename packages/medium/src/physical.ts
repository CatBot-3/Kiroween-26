import { codeToChar } from '@ghostline/modem';
import { baselineRepair, LOW_CONFIDENCE, protectedNameTokens, type RepairOptions, type RxChar } from './repair.ts';
import { editDistance } from './safety.ts';
import { WORDS } from './words.ts';

/**
 * Opt-in physical repair (LB-3 experiment; not wired into any published path).
 *
 * The rule repairer guesses at damaged words by string distance. This layer instead inverts
 * the physical damage on the received Baudot codes. One received code was either
 *   - deleted:   the sent code was inserted at some position (any of the letter codes), or
 *   - bit-flipped: the sent code differs from the received code in exactly one of 5 bits.
 * It reads only what a live receiver has: each character's code, its page and its confidence.
 * It never sees the clean text or how the damage was made.
 *
 * Odds. For one fixed clean word, one specific deleted-letter outcome is five times as likely
 * as one specific single-bit-flip outcome when drops and flips are equally frequent: a flip has
 * 5 bits to choose from, a deletion has none. So a deletion reading weighs 1 and a flip reading
 * weighs FLIP_WEIGHT = 1/5. A flip at a low-confidence character is not penalised, because
 * that is where a flip is expected. A word is chosen only when it outweighs all other readings
 * by MIN_ODDS; otherwise the token stays exactly as received.
 *
 * Space and line feed are codes too. A bit flip turns a letter into a space (code 4) or an LF
 * (code 2), which splits or glues words. Such a character is restored when the merged word
 * is a known word and the single-bit change is possible.
 *
 * Baseline first. baselineRepair (shift repair, numbers, times, GA/SK turn end and its one-edit
 * word fixer) runs on the received text, and every token it changed is kept as it made it. This
 * layer edits only a token the baseline left exactly as received, so it can add corrections but
 * cannot undo one. When the readings are too close it abstains and the baseline text stands.
 *
 * Guardrails: known words, GA and SK, numbers, tokens after a number, AM/PM/GA/SK as targets,
 * non-letter characters, single letters, and a last token within one edit of GA or SK are never
 * edited. A token that merely looks like figures on the other page is not excluded: the
 * baseline already decided about shifts, and an unchanged token is fair game.
 */
export const FLIP_WEIGHT = 1 / 5;
export const MIN_ODDS = 2;

export interface PhysicalEdit {
  kind: 'token' | 'space-flip';
  from: string;
  to: string;
}

export interface RankContext {
  token: string;
  /** Code-valid candidate words, best physical odds first. */
  candidates: string[];
  /** Physical weight of each candidate (deleted code 1, flipped bit 1/5, both added), same order. */
  weights?: number[];
  /** Up to three tokens before and after, as already repaired on the left and as received on the right. */
  before: string;
  after: string;
}
export type ReconsiderContext = Required<Omit<RankContext, 'weights'>> & { weights: number[] };

export interface PhysicalOptions extends Pick<RepairOptions, 'strictShift' | 'protectNames'> {
  /**
   * Opt-in, needs `protectNames`; ignored without it. 'evidence' lets this layer edit a token
   * inside a protected name span, but only when the decoder's own per-character confidence
   * supports it: the edit must be one deleted code or one flipped bit that sits at (a flip) or
   * next to (a deletion) a character below LOW_CONFIDENCE, it must produce a known word, and it
   * must be the only such word. Anything else leaves the name as received. Reads no clean text,
   * no damage label and no name list. With constant confidence (all characters above the
   * threshold) it behaves exactly like plain `protectNames`. Default off.
   */
  nameRecovery?: 'evidence';
  /**
   * Optional contextual ranker for a token the physical odds could not decide. It gets the
   * candidate words (best first) and the tokens around the damaged one, and returns one of
   * the candidates or null to leave the token alone. Not used by default.
   */
  rank?: (ctx: RankContext) => string | null;
  /**
   * Optional second look at a short word that is already valid, or a lone unknown letter, where
   * one deleted code (or flipped bit) would give a different word. Returns a candidate or null
   * to keep the token. Without this hook such tokens are never edited. Not used by default.
   */
  reconsider?: (ctx: ReconsiderContext) => string | null;
}

export interface PhysicalResult {
  /** Final text: baselineRepair's output, plus physical edits to tokens it left as received. */
  text: string;
  /** The received text with only the physical edits applied. */
  restored: string;
  edits: PhysicalEdit[];
  /** Damaged-looking tokens left as received because the readings were too close. */
  ambiguous: string[];
}

const LETTERS: ReadonlyMap<number, string> = (() => {
  const m = new Map<number, string>();
  for (let c = 0; c < 32; c++) {
    const ch = codeToChar(c, 'LTRS');
    if (/^[A-Z]$/.test(ch)) m.set(c, ch);
  }
  return m;
})();

const CODE_OF: ReadonlyMap<string, number> = new Map([...LETTERS].map(([c, ch]) => [ch, c]));

const known = (w: string) => WORDS.has(w) || (w.length > 3 && w.endsWith('S') && WORDS.has(w.slice(0, -1)));
const NEVER_TARGET = new Set(['AM', 'PM', 'GA', 'SK']);
const isPlain = (c: RxChar) => c.shift === 'LTRS' && /^[A-Z]$/.test(c.ch) && LETTERS.get(c.code) === c.ch;
const isBreak = (c: RxChar | undefined) => !c || c.ch === ' ' || c.ch === '\n';
const numberish = (t: string) => /[0-9]/.test(t) && (t.match(/[0-9]/g) ?? []).length * 2 >= t.length;
const SPACE_CODE = 4;
const LF_CODE = 2;

/** Every known word one deleted letter or one flipped bit away from these codes, with its weight. */
function readings(codes: readonly number[], conf: readonly number[]): Map<string, number> {
  const txt = (a: readonly number[]) => a.map((c) => LETTERS.get(c) ?? '?').join('');
  const out = new Map<string, number>();
  const token = txt(codes);
  for (let p = 0; p <= codes.length; p++) {
    for (const ch of LETTERS.values()) {
      const w = txt(codes.slice(0, p)) + ch + txt(codes.slice(p));
      if (WORDS.has(w)) out.set(w, 1);
    }
  }
  const flips = new Map<string, number>();
  for (let p = 0; p < codes.length; p++) {
    for (let b = 0; b < 5; b++) {
      const ch = LETTERS.get(codes[p] ^ (1 << b));
      if (!ch) continue;
      const w = txt(codes.slice(0, p)) + ch + txt(codes.slice(p + 1));
      if (w === token || !WORDS.has(w)) continue;
      flips.set(w, Math.max(flips.get(w) ?? 0, FLIP_WEIGHT * (conf[p] < LOW_CONFIDENCE ? 5 : 1)));
    }
  }
  for (const [w, x] of flips) out.set(w, (out.get(w) ?? 0) + x);
  return out;
}

/**
 * Readings of a protected name token that the received confidences support. A flip counts only at
 * a low-confidence character. A deleted code counts only beside one (a lost character leaves no
 * character of its own, so its neighbours are the only place the decoder can show doubt).
 * Returns the single supported known word, or null when there is none or more than one.
 */
function supportedName(codes: readonly number[], conf: readonly number[]): string | null {
  const low = (i: number) => i >= 0 && i < conf.length && conf[i] < LOW_CONFIDENCE;
  const txt = (a: readonly number[]) => a.map((c) => LETTERS.get(c) ?? '?').join('');
  const token = txt(codes);
  const found = new Set<string>();
  for (let p = 0; p <= codes.length; p++) {
    if (!low(p - 1) && !low(p)) continue;
    for (const ch of LETTERS.values()) {
      const w = txt(codes.slice(0, p)) + ch + txt(codes.slice(p));
      if (WORDS.has(w) && !NEVER_TARGET.has(w)) found.add(w);
    }
  }
  for (let p = 0; p < codes.length; p++) {
    if (!low(p)) continue;
    for (let b = 0; b < 5; b++) {
      const ch = LETTERS.get(codes[p] ^ (1 << b));
      if (!ch) continue;
      const w = txt(codes.slice(0, p)) + ch + txt(codes.slice(p + 1));
      if (w !== token && WORDS.has(w) && !NEVER_TARGET.has(w)) found.add(w);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

function decide(r: Map<string, number>): string | null {
  const ordered = [...r].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (!ordered.length) return null;
  const rest = ordered.slice(1).reduce((s, [, x]) => s + x, 0);
  return rest === 0 || ordered[0][1] >= MIN_ODDS * rest ? ordered[0][0] : null;
}

interface MergeHit {
  p: number;
  letter: string;
  l: number;
  r: number;
  unknown: number;
  from: string;
}

/** Restore a space or LF that was one bit away from a letter, when that makes a known word. */
function restoreBreaks(chars: RxChar[]): { chars: RxChar[]; edits: PhysicalEdit[] } {
  const s = chars.map((c) => c.ch).join('');
  const hits: MergeHit[] = [];
  for (let p = 0; p < chars.length; p++) {
    const ch = chars[p].ch;
    if (ch !== ' ' && ch !== '\n') continue;
    if (ch === '\n' && chars[p - 1]?.ch === '\r') continue; // a real line break
    let l = p;
    while (l > 0 && isPlain(chars[l - 1])) l--;
    let r = p + 1;
    while (r < chars.length && isPlain(chars[r])) r++;
    // Whole tokens only: a figures character or punctuation next to the run is not ours to merge.
    if (!isBreak(chars[l - 1])) continue;
    if (!isBreak(chars[r])) continue;
    const left = s.slice(l, p);
    const right = s.slice(p + 1, r);
    const code = ch === ' ' ? SPACE_CODE : LF_CODE;
    const found: string[] = [];
    for (let b = 0; b < 5; b++) {
      const letter = LETTERS.get(code ^ (1 << b));
      if (!letter) continue;
      const w = left + letter + right;
      const loneSide = (left && !known(left)) || (right && !known(right)) || (!left && !right);
      if (known(w) && loneSide && !NEVER_TARGET.has(w) && (left || right || ch === ' ')) found.push(letter);
    }
    if (found.length !== 1) continue;
    const unknown = (left && !known(left) ? 1 : 0) + (right && !known(right) ? 1 : 0);
    hits.push({ p, letter: found[0], l, r, unknown, from: left + ch + right });
  }
  const out = chars.map((c) => ({ ...c }));
  const edits: PhysicalEdit[] = [];
  for (const h of hits) {
    // Two readings that share a token compete; the one that explains more unknown tokens wins.
    const rivals = hits.filter((o) => o !== h && !(o.r < h.l || h.r < o.l));
    if (rivals.some((o) => o.unknown >= h.unknown)) continue;
    const code = CODE_OF.get(h.letter) ?? 0;
    out[h.p] = { ch: h.letter, code, shift: 'LTRS', confidence: out[h.p].confidence };
    edits.push({ kind: 'space-flip', from: h.from, to: s.slice(h.l, h.p) + h.letter + s.slice(h.p + 1, h.r) });
  }
  return { chars: out, edits };
}

export function physicalRepair(input: readonly RxChar[], opts: PhysicalOptions = {}): PhysicalResult {
  const { chars, edits: breakEdits } = restoreBreaks([...input]);
  const edits: PhysicalEdit[] = [...breakEdits];
  const ambiguous: string[] = [];
  const restored = chars.map((c) => c.ch).join('');

  // Baseline first: the published rules (shift repair, numbers, times, turn end, one-edit word
  // fixer) run on the text unchanged. Every token they changed is theirs and is kept. This layer
  // may only edit a token the baseline left exactly as received.
  const base = baselineRepair(restored, { strictShift: opts.strictShift, protectNames: opts.protectNames });
  const rawParts = restored.split(/( +|\n)/);
  const baseParts = base.split(/( +|\n)/);
  if (rawParts.length !== baseParts.length) return { text: base, restored, edits, ambiguous };

  // Tokens are the even parts; offsets index into chars (restoreBreaks keeps the length).
  const tokens: Array<{ k: number; start: number; end: number }> = [];
  let off = 0;
  rawParts.forEach((part, k) => {
    if (k % 2 === 0 && part) tokens.push({ k, start: off, end: off + part.length });
    off += part.length;
  });
  const lastIdx = tokens.length - 1;
  // Name spans after an explicit cue (opt-in): neither the baseline nor this layer edits them.
  const frozen = opts.protectNames ? protectedNameTokens(rawParts, opts.protectNames) : new Set<number>();
  const out = [...baseParts];

  tokens.forEach((t, n) => {
    const tok = rawParts[t.k];
    if (baseParts[t.k] !== tok) return; // the baseline made a correction: keep it
    const slice = chars.slice(t.start, t.end);
    const prev = n > 0 ? baseParts[tokens[n - 1].k] : '';
    const guarded =
      !slice.every(isPlain) ||
      NEVER_TARGET.has(tok) ||
      numberish(prev) ||
      numberish(n > 0 ? rawParts[tokens[n - 1].k] : '') ||
      (n === lastIdx && (editDistance(tok, 'GA', 1) <= 1 || editDistance(tok, 'SK', 1) <= 1));
    if (guarded) return;
    if (frozen.has(t.k)) {
      // Protected name span: edited only on decoder evidence (opt-in), never by string distance.
      if (opts.nameRecovery !== 'evidence' || known(tok) || tok.length < 2 || !slice.every(isPlain)) return;
      const word = supportedName(slice.map((c) => c.code), slice.map((c) => c.confidence));
      if (word) {
        out[t.k] = word;
        edits.push({ kind: 'token', from: tok, to: word });
      }
      return;
    }
    // Left neighbours are already repaired; right neighbours are as the baseline left them.
    const before = tokens.slice(Math.max(0, n - 3), n).map((x) => out[x.k]).join(' ');
    const after = tokens.slice(n + 1, n + 4).map((x) => baseParts[x.k]).join(' ');
    // A valid word or a lone letter: only the opt-in reconsider hook may touch it.
    if (tok.length < 2 || known(tok)) {
      if (!opts.reconsider || tok.length > 4 || /^[AIUQ]$/.test(tok)) return;
      const rr = readings(slice.map((c) => c.code), slice.map((c) => c.confidence));
      for (const w of NEVER_TARGET) rr.delete(w);
      if (!rr.size) return;
      const cand = [...rr].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      const pick = opts.reconsider({ token: tok, candidates: cand.map(([w]) => w), weights: cand.map(([, x]) => x), before, after });
      if (pick && cand.some(([w]) => w === pick)) {
        out[t.k] = pick;
        edits.push({ kind: 'token', from: tok, to: pick });
      }
      return;
    }
    const r = readings(slice.map((c) => c.code), slice.map((c) => c.confidence));
    for (const w of NEVER_TARGET) r.delete(w);
    let word = decide(r);
    if (!word && r.size > 1) {
      ambiguous.push(tok);
      const sorted = [...r].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      const candidates = sorted.map(([w]) => w);
      const pick = opts.rank?.({ token: tok, candidates, weights: sorted.map(([, x]) => x), before, after });
      if (pick && candidates.includes(pick)) word = pick;
    }
    if (!word) return;
    out[t.k] = word;
    edits.push({ kind: 'token', from: tok, to: word });
  });
  return { text: out.join(''), restored, edits, ambiguous };
}
