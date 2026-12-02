import { alternateReading, type Shift, type TtyEvent } from '@ghostline/modem';

export interface TChar {
  ch: string;
  code: number;
  shift: Shift;
  t0: number;
  confidence: number;
  low: boolean;
  /** The same code on the other page, for the repair layer and the raw view. */
  alt: string;
}

export type TItem = { kind: 'char'; c: TChar } | { kind: 'shift'; shift: Shift; t0: number } | { kind: 'error'; t0: number };

export interface TLine {
  t0: number;
  items: TItem[];
}

export interface Transcript {
  lines: TLine[];
  charCount: number;
  lowCount: number;
  errorCount: number;
}

export interface TranscriptOptions {
  lowConfidence?: number;
  gapSeconds?: number;
}

/** Group decoder events into timestamped lines (recording-decoder RD-7). */
export function buildTranscript(events: readonly TtyEvent[], opts: TranscriptOptions = {}): Transcript {
  const lowThr = opts.lowConfidence ?? 0.5;
  const gap = opts.gapSeconds ?? 2;
  const lines: TLine[] = [];
  let cur: TLine | null = null;
  let lastT = -Infinity;
  let lastWasCr = false;
  let charCount = 0, lowCount = 0, errorCount = 0;

  const line = (t0: number): TLine => {
    if (!cur || t0 - lastT > gap) {
      cur = { t0, items: [] };
      lines.push(cur);
    }
    return cur;
  };

  for (const e of events) {
    if (e.kind === 'signal') continue;
    if (e.kind === 'framing-error') {
      line(e.t0).items.push({ kind: 'error', t0: e.t0 });
      lastT = e.t0;
      errorCount++;
      continue;
    }
    if (e.kind === 'shift') {
      line(e.t0).items.push({ kind: 'shift', shift: e.shift, t0: e.t0 });
      lastT = e.t0;
      continue;
    }
    const isCr = e.char === '\r';
    const isLf = e.char === '\n';
    if (isCr || isLf) {
      // CR, LF and CR LF each end the line once.
      if (!(isLf && lastWasCr)) {
        line(e.t0);
        cur = null;
      }
      lastWasCr = isCr;
      lastT = e.t0;
      continue;
    }
    lastWasCr = false;
    if (e.char === '\u0000' || e.char === '\u0007') {
      lastT = e.t0;
      continue;
    }
    const low = e.confidence < lowThr;
    line(e.t0).items.push({
      kind: 'char',
      c: { ch: e.char, code: e.code, shift: e.shift, t0: e.t0, confidence: e.confidence, low, alt: alternateReading(e.code, e.shift) },
    });
    lastT = e.t0;
    charCount++;
    if (low) lowCount++;
  }
  return { lines, charCount, lowCount, errorCount };
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Clean: text only, one line per transcript line. Raw: times, shift codes and framing errors. */
export function transcriptText(t: Transcript, view: 'clean' | 'raw'): string {
  const out: string[] = [];
  for (const l of t.lines) {
    let s = '';
    for (const it of l.items) {
      if (it.kind === 'char') s += it.c.ch;
      else if (view === 'raw') s += it.kind === 'shift' ? `[${it.shift}]` : '[?]';
    }
    if (view === 'clean') out.push(s);
    else out.push(`${formatTime(l.t0)}  ${s}`);
  }
  // Drop trailing empty lines from a final CR LF in clean view.
  while (view === 'clean' && out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}
