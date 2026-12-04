// What the TTY's thermal printer has printed so far (tty-3d T3-6.2). The reference device prints
// 24 characters per line, the other person in capitals and what you type in lowercase, and
// divides long words. A line is printed when it is full, at a newline, or when its turn closes.
import type { Turn } from '../audio/turns.ts';
import { PRINTER } from './layout.ts';

export interface PaperLine {
  who: Turn['who'];
  text: string;
}

export interface PaperState {
  /** Lines already printed, oldest first. */
  lines: PaperLine[];
  /** Text of the line being collected (shown on the display, not yet printed). */
  pending: string;
}

/** Word-wrap one turn's text into printer lines; the last line may be partial. */
export function wrapLines(text: string, cols: number = PRINTER.cols): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (word === '') {
        // Repeated spaces: keep one between words, drop at the start of a line.
        continue;
      }
      let w = word;
      const sep = line ? 1 : 0;
      if (line.length + sep + w.length <= cols) {
        line += (sep ? ' ' : '') + w;
        continue;
      }
      if (w.length <= cols) {
        out.push(line);
        line = w;
        continue;
      }
      // Longer than a line: divide it, filling the current line first.
      if (line) {
        const room = cols - line.length - 1;
        if (room >= 3) {
          line += ' ' + w.slice(0, room);
          w = w.slice(room);
        }
        out.push(line);
        line = '';
      }
      while (w.length > cols) {
        out.push(w.slice(0, cols));
        w = w.slice(cols);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

/**
 * Printed paper for a call. `unsent` characters at the end of the last outgoing turn are still
 * queued (the tones have not played yet), so they are neither printed nor counted.
 */
export function paperState(turns: readonly Turn[], unsent = 0): PaperState {
  const lines: PaperLine[] = [];
  let pending = '';
  turns.forEach((t, i) => {
    const last = i === turns.length - 1;
    let text = t.text;
    if (last && t.who === 'us' && unsent > 0) text = text.slice(0, Math.max(0, text.length - unsent));
    text = t.who === 'them' ? text.toUpperCase() : text.toLowerCase();
    const wrapped = wrapLines(text);
    const finished = !t.open && !(last && unsent > 0);
    if (finished) {
      while (wrapped.length && wrapped[wrapped.length - 1] === '') wrapped.pop();
      for (const l of wrapped) lines.push({ who: t.who, text: l });
    } else {
      for (const l of wrapped.slice(0, -1)) lines.push({ who: t.who, text: l });
      if (last) pending = wrapped[wrapped.length - 1];
    }
  });
  return { lines, pending };
}

/** The display's text: the tail of the whole call in both directions, newest at the right. */
export function displayTail(turns: readonly Turn[], unsent = 0, chars = 20): string {
  let s = '';
  turns.forEach((t, i) => {
    let text = t.text;
    if (i === turns.length - 1 && t.who === 'us' && unsent > 0) text = text.slice(0, Math.max(0, text.length - unsent));
    if (!text) return;
    s += (s ? ' ' : '') + text.replace(/\n/g, ' ');
  });
  return s.toUpperCase().slice(-chars);
}

/**
 * What each of the display's cells shows: the last `cells` characters, newest at the right, with a
 * cursor after them while there is room for one. Off, every cell is blank.
 */
export function displayCells(text: string, powered: boolean, cells = 20): string {
  if (!powered) return ' '.repeat(cells);
  const tail = text.slice(-cells);
  return (tail.length < cells ? tail + '_' : tail).padStart(cells, ' ');
}
