import { normalizeForTty } from '@ghostline/modem';

/** About 22 s of tones at 6.5 characters per second (steering llm-bridge.md). */
export const MAX_REPLY_CHARS = 140;
const SUFFIX = ' GA';
const END_WORDS = new Set(['GA', 'SK']);

const LABEL = /^\s*REPLY\s*:\s*/i;

/** Uppercase TTY text with single spaces, no newlines. */
function clean(text: string): string {
  const t = normalizeForTty(text).text;
  return t.replace(/\s+/g, ' ');
}

/** Remove trailing GA / SK / GA OR SK words. */
function stripEndTokens(words: string[]): string[] {
  const w = [...words];
  for (;;) {
    const last = w[w.length - 1];
    if (last && END_WORDS.has(last)) {
      w.pop();
      // "GA OR SK": drop the OR too, so the GA before it is removed next.
      if (last === 'SK' && w[w.length - 1] === 'OR' && w[w.length - 2] === 'GA') w.pop();
      continue;
    }
    return w;
  }
}

/** Fit words into `max` characters (joined by spaces), cutting at a word boundary. */
function fit(words: string[], max: number): string {
  let out = '';
  for (const word of words) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > max) {
      if (!out) return word.slice(0, max); // one huge word: hard cut
      break;
    }
    out = next;
  }
  return out;
}

/**
 * Shape model output into one TTY turn (LB-1): TTY character set only, at most
 * 140 characters, ending with " GA". Enforced in code, not only in the prompt.
 */
export function postProcessReply(text: string): string {
  const words = stripEndTokens(clean(text).replace(LABEL, '').trim().split(' ').filter(Boolean));
  const body = fit(words, MAX_REPLY_CHARS - SUFFIX.length);
  return body ? body + SUFFIX : 'GA';
}

/**
 * Streaming form of postProcessReply. push() returns text ready to transmit now
 * (whole words only); finish() returns the rest and the final " GA".
 * The concatenation of everything returned is always a valid TTY turn.
 */
export class ReplyShaper {
  private pending = '';
  private emitted = '';
  private held: string[] = []; // trailing GA/SK/OR words that might be end tokens
  private full = false;
  private started = false;

  /** Characters emitted so far. */
  get sent(): string {
    return this.emitted;
  }

  push(token: string): string {
    if (!this.started) {
      // Drop a leading REPLY: label even if it arrives split over tokens.
      this.pending += token;
      const c = clean(this.pending).trimStart();
      if (/^R(E(P(L(Y ?:?)?)?)?)?$/.test(c) || c === '') return '';
      this.pending = c.replace(LABEL, '');
      this.started = true;
    } else {
      this.pending += token;
    }
    const norm = clean(this.pending);
    // Only whole words: keep the last (possibly partial) word pending.
    const lastSpace = norm.lastIndexOf(' ');
    if (lastSpace < 0) {
      this.pending = norm;
      return '';
    }
    const ready = norm.slice(0, lastSpace).split(' ').filter(Boolean);
    this.pending = norm.slice(lastSpace + 1);
    return this.emitWords(ready);
  }

  finish(): string {
    if (!this.started) this.pending = clean(this.pending).trimStart().replace(LABEL, '');
    const rest = clean(this.pending).trim().split(' ').filter(Boolean);
    this.pending = '';
    let out = this.emitWords(rest);
    // Held words at the very end: drop end tokens (GA, SK, GA OR SK), keep the rest
    // (e.g. a final "OR"), then add exactly one GA.
    const keep = stripEndTokens(this.held);
    this.held = [];
    out += this.emitPlain(keep);
    out += this.emitted ? SUFFIX : 'GA';
    this.emitted += this.emitted ? SUFFIX : 'GA';
    return out;
  }

  private emitWords(words: string[]): string {
    let out = '';
    for (const w of words) {
      if (this.full) break;
      if (END_WORDS.has(w) || w === 'OR') {
        this.held.push(w);
        continue;
      }
      // A normal word after held words: the held words were real words; release them.
      const group = [...this.held, w];
      this.held = [];
      out += this.emitPlain(group);
    }
    return out;
  }

  private emitPlain(words: string[]): string {
    let out = '';
    for (const g of words) {
      if (this.full) break;
      {
        const piece = this.emitted ? ` ${g}` : g;
        if (this.emitted.length + piece.length + SUFFIX.length > MAX_REPLY_CHARS) {
          if (!this.emitted) {
            // One huge first word: hard cut to fit.
            const cut = g.slice(0, MAX_REPLY_CHARS - SUFFIX.length);
            this.emitted = cut;
            out += cut;
          }
          this.full = true;
          break;
        }
        this.emitted += piece;
        out += piece;
      }
    }
    return out;
  }
}
