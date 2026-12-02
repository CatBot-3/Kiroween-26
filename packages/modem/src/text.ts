import type { TtyEvent } from './decoder.ts';

/**
 * Display text from decoder events: CR LF, lone CR and lone LF become '\n';
 * NUL and BEL are dropped. Shift, signal and framing-error events are ignored.
 */
export function eventsToText(events: readonly TtyEvent[]): string {
  let out = '';
  let lastCr = false;
  for (const e of events) {
    if (e.kind !== 'char') continue;
    const c = e.char;
    if (c === '\r') {
      out += '\n';
      lastCr = true;
      continue;
    }
    if (c === '\n') {
      if (!lastCr) out += '\n';
      lastCr = false;
      continue;
    }
    lastCr = false;
    if (c === '\u0000' || c === '\u0007') continue;
    out += c;
  }
  return out;
}

/** Character error rate by Levenshtein distance: (S + D + I) / reference length. */
export function cer(ref: string, hyp: string): { errors: number; length: number; cer: number } {
  const a = Array.from(ref);
  const b = Array.from(hyp);
  if (a.length === 0) return { errors: b.length, length: 0, cer: b.length === 0 ? 0 : 1 };
  let prev = new Uint32Array(b.length + 1);
  let cur = new Uint32Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const sub = prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      const del = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      cur[j] = sub < del ? (sub < ins ? sub : ins) : del < ins ? del : ins;
    }
    [prev, cur] = [cur, prev];
  }
  const errors = prev[b.length];
  return { errors, length: a.length, cer: errors / a.length };
}
