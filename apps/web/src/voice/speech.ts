/** Turning received TTY text into speech (voice-mode VM-1). */

/** Common TTY abbreviations, spoken as words (VM-1.2). Keys are uppercase whole words. */
const ABBREVIATIONS: Record<string, string> = {
  GA: 'go ahead',
  SK: 'end of call',
  Q: 'question',
  QQ: 'question',
  PLS: 'please',
  THX: 'thanks',
  TNX: 'thanks',
  U: 'you',
  UR: 'your',
  R: 'are',
  OIC: 'oh I see',
  HD: 'hold',
  NBR: 'number',
  MSG: 'message',
  TMW: 'tomorrow',
  CUL: 'see you later',
};

/** Lowercase TTY text and expand abbreviations so a speech engine reads it as words, not letters. */
export function ttyToSpeech(text: string): string {
  return text
    .replace(/[A-Za-z]+/g, (w) => {
      const up = w.toUpperCase();
      if (/^X{2,}$/.test(up)) return 'correction';
      return ABBREVIATIONS[up] ?? w.toLowerCase();
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Collects received characters and releases them as one phrase after a quiet gap (VM-1.1). */
export class PhraseChunker {
  private pending = '';
  private last = -Infinity;
  readonly quietSeconds: number;
  constructor(quietSeconds = 1.0) {
    this.quietSeconds = quietSeconds;
  }

  push(ch: string, t: number): void {
    this.pending += ch;
    this.last = t;
  }

  /** The pending phrase if the line has been quiet long enough, else null. */
  due(t: number): string | null {
    if (t - this.last < this.quietSeconds || !this.pending.trim()) return null;
    const out = this.pending.trim();
    this.pending = '';
    return out;
  }

  /** Text is waiting to be released. */
  get hasPending(): boolean {
    return this.pending.trim().length > 0;
  }

  clear(): void {
    this.pending = '';
    this.last = -Infinity;
  }
}
