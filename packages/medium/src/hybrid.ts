import { baselineRepair, LOW_CONFIDENCE, type RepairInput } from './repair.ts';
import { editDistance } from './safety.ts';
import { WORDS } from './words.ts';

/**
 * Opt-in experiment (llm-bridge task 14). The rule repairer is the default answer. A model
 * token replaces the rule token only when all of these hold, token by token:
 *   - the raw, model and rule texts split into the same tokens with the same separators;
 *   - none of the three tokens holds a digit or $ # :, or is GA, SK, AM or PM;
 *   - the rule token is not already a known word;
 *   - the model token is a known word, within two edits of the raw token, with the same
 *     trailing punctuation;
 *   - the decoder marked the raw token: it overlaps a repair candidate or has a character
 *     below LOW_CONFIDENCE.
 * Anything else keeps the rule token. The model text is never used as a whole.
 */
export interface HybridResult {
  /** The hybrid text. Equals baselineRepair(raw) when no model token was accepted. */
  text: string;
  /** Model tokens accepted over the rule token. */
  accepted: number;
  /** Tokens where the model differed from both raw and rules and was not accepted. */
  rejected: number;
}

const SPLIT = /( +|\n)/;
const isSep = (p: string) => p === '\n' || /^ +$/.test(p);
const PROTECTED = /[0-9$#:]|^(?:GA|SK|AM|PM)[.,?!]*$/;
const WORD_TOKEN = /^([A-Z]+)([.,?!:;]*)$/;
const known = (w: string) => WORDS.has(w) || (w.length > 3 && w.endsWith('S') && WORDS.has(w.slice(0, -1)));

export function hybridRepair(input: RepairInput, modelText: string): HybridResult {
  const rule = baselineRepair(input.raw);
  const keep: HybridResult = { text: rule, accepted: 0, rejected: 0 };
  // Compare without trailing whitespace; the rule text's own trailing whitespace is kept.
  const parts = (s: string) => {
    const p = s.split(SPLIT);
    while (p.length && (p[p.length - 1] === '' || isSep(p[p.length - 1]))) p.pop();
    return p;
  };
  const rawParts = parts(input.raw);
  const ruleParts = parts(rule);
  const modelParts = parts(modelText);
  const sameShape = (a: string[], b: string[]) => a.length === b.length && a.every((p, i) => (isSep(p) ? p === b[i] : !isSep(b[i])));
  // The rules may drop a trailing newline; a different shape means no per-token comparison.
  if (!sameShape(rawParts, ruleParts) || !sameShape(rawParts, modelParts)) {
    return { ...keep, rejected: modelText.trim() && modelText.trim() !== rule.trim() ? 1 : 0 };
  }
  let accepted = 0;
  let rejected = 0;
  let offset = 0;
  const out = rawParts.map((r, i) => {
    const start = offset;
    offset += r.length;
    const m = modelParts[i];
    const b = ruleParts[i];
    if (isSep(r) || m === r || m === b) return b;
    const take = () => {
      accepted++;
      return m;
    };
    const mw = m.match(WORD_TOKEN);
    const rw = r.match(WORD_TOKEN);
    const bw = b.match(WORD_TOKEN);
    const marked =
      input.candidates.some((c) => c.start < offset && c.end > start) ||
      input.confidence.slice(start, offset).some((c) => c < LOW_CONFIDENCE);
    const ok =
      !!mw && !!rw && !!bw &&
      ![r, m, b].some((t) => PROTECTED.test(t)) &&
      !known(bw[1]) &&
      known(mw[1]) &&
      mw[2] === rw[2] &&
      editDistance(rw[1], mw[1], 2) <= 2 &&
      marked;
    if (ok) return take();
    rejected++;
    return b;
  });
  return { text: out.join('') + rule.slice(rule.trimEnd().length), accepted, rejected };
}
