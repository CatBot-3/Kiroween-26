export type Speaker = 'them' | 'us';

export interface Turn {
  id: number;
  who: Speaker;
  text: string;
  t0: number;
  open: boolean;
  /** How the turn ended: 'GA', 'SK', 'GA OR SK', 'silence' or 'interrupted'. */
  end?: string;
}

/** The end-of-turn token a text ends with, if any: GA, SK or GA OR SK as whole words. */
export function endToken(text: string): 'GA' | 'SK' | 'GA OR SK' | null {
  const t = text.replace(/\s+$/, '');
  if (/(^|\s)GA OR SK$/.test(t)) return 'GA OR SK';
  if (/(^|\s)GA$/.test(t)) return 'GA';
  if (/(^|\s)SK$/.test(t)) return 'SK';
  return null;
}

/**
 * Splits a TTY conversation into turns (LA-8). An incoming turn closes when it
 * ends with GA / SK / GA OR SK and then a newline arrives or `settleSeconds`
 * pass without characters, so a word like GAS never closes a turn early.
 * Optional `silenceSeconds` also closes a turn after that much silence (used
 * by Medium mode: 4 s).
 */
export class TurnTracker {
  private list: Turn[] = [];
  private nextId = 1;
  private lastCharT = 0;

  private readonly opts: { settleSeconds?: number; silenceSeconds?: number };

  constructor(opts: { settleSeconds?: number; silenceSeconds?: number } = {}) {
    this.opts = opts;
  }

  get turns(): readonly Turn[] {
    return this.list;
  }

  private open(who: Speaker = 'them'): Turn | undefined {
    const last = this.list[this.list.length - 1];
    return last && last.open && last.who === who ? last : undefined;
  }

  /** Add one received character. Returns the turn that closed, if any. */
  addIncoming(ch: string, t: number): Turn | null {
    const ours = this.open('us');
    if (ours) this.close(ours, endToken(ours.text) ?? 'interrupted');
    let turn = this.open();
    let closed: Turn | null = null;
    if (turn && endToken(turn.text) && /[A-Z0-9]/.test(ch) && /\s$/.test(turn.text)) {
      // Token followed by whitespace then a new word: the previous turn really ended.
      closed = this.close(turn, endToken(turn.text)!);
      turn = undefined;
    }
    if (!turn) {
      if (ch === ' ' || ch === '\n') return closed;
      turn = { id: this.nextId++, who: 'them', text: '', t0: t, open: true };
      this.list = [...this.list, turn];
    }
    turn.text += ch;
    this.list = [...this.list];
    this.lastCharT = t;
    if (ch === '\n') {
      const tok = endToken(turn.text);
      if (tok) return this.close(turn, tok);
    }
    return closed;
  }

  /**
   * Keystroke mode (virtual TTY): append one sent character to an open "us"
   * turn, starting one if needed. The turn closes like an incoming one.
   */
  appendOutgoing(ch: string, t: number): Turn {
    const theirs = this.open();
    if (theirs) this.close(theirs, endToken(theirs.text) ?? 'interrupted');
    let turn = this.open('us');
    if (!turn) {
      turn = { id: this.nextId++, who: 'us', text: '', t0: t, open: true };
      this.list = [...this.list, turn];
    }
    turn.text += ch;
    this.lastOutT = t;
    this.list = [...this.list];
    return turn;
  }

  private lastOutT = 0;

  /** Call periodically with the current time; closes a settled turn. */
  tick(t: number): Turn | null {
    const ours = this.open('us');
    if (ours) {
      if (endToken(ours.text) && t - this.lastOutT >= (this.opts.settleSeconds ?? 1)) return this.close(ours, endToken(ours.text)!);
      return null;
    }
    const turn = this.open();
    if (!turn) return null;
    const idle = t - this.lastCharT;
    const tok = endToken(turn.text);
    if (tok && idle >= (this.opts.settleSeconds ?? 1)) return this.close(turn, tok);
    if (this.opts.silenceSeconds !== undefined && idle >= this.opts.silenceSeconds) return this.close(turn, 'silence');
    return null;
  }

  addOutgoing(text: string, t: number): Turn {
    const open = this.open() ?? this.open('us');
    if (open) this.close(open, endToken(open.text) ?? 'interrupted');
    const turn: Turn = { id: this.nextId++, who: 'us', text, t0: t, open: false, end: endToken(text) ?? undefined };
    this.list = [...this.list, turn];
    return turn;
  }

  clear(): void {
    this.list = [];
  }

  private close(turn: Turn, end: string): Turn {
    turn.open = false;
    turn.end = end;
    turn.text = turn.text.replace(/\s+$/, '');
    this.list = [...this.list];
    return turn;
  }
}
