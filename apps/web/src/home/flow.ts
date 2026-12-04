// The signal-flow diagram's model (site-flow SF-4): text -> characters -> Baudot codes with shifts
// -> a schedule of when each code is on the line. Built from the modem's own code generator and
// timing, so the diagram shows exactly what encodeCodes() plays.
import { CR, FIGS, LF, LTRS, newCodeState, normalizeForTty, textToCodes, transmissionSeconds } from '@ghostline/modem';

export type CodeKind = 'char' | 'LTRS' | 'FIGS';

export interface FlowCode {
  code: number;
  /** The 5 data bits in the order they are sent (bit 1 first). */
  bits: number[];
  kind: CodeKind;
  /** What the code stands for: the character, CR, LF, or the shift's name. */
  label: string;
  /** Index into `chars` of the character this code belongs to. */
  char: number;
  /** Seconds from the start of the burst. */
  start: number;
  end: number;
}

export interface FlowChar {
  /** As typed. */
  ch: string;
  /** What the TTY sends for it (upper case), or '' if it has no TTY code. */
  sent: string;
  /** Indices into `codes`. */
  codes: number[];
}

export interface Flow {
  text: string;
  chars: FlowChar[];
  codes: FlowCode[];
  /** Characters with no TTY code, in order, once each. */
  dropped: string[];
  /** Seconds for the whole burst, as encodeCodes renders it. */
  duration: number;
  /** One code on the line (start bit, 5 data bits, stop bits). */
  perCode: number;
}

/** Characters per second at the encoder's timing (about 6). */
export const CHARS_PER_SECOND = 1 / (transmissionSeconds(1) - transmissionSeconds(0));

const bitsOf = (code: number) => [0, 1, 2, 3, 4].map((i) => (code >> i) & 1);

export function buildFlow(text: string): Flow {
  const state = newCodeState();
  const perCode = transmissionSeconds(1) - transmissionSeconds(0);
  const leadIn = transmissionSeconds(0) / 2;
  const chars: FlowChar[] = [];
  const codes: FlowCode[] = [];
  const dropped: string[] = [];
  for (const ch of text) {
    const sent = normalizeForTty(ch).text;
    const fc: FlowChar = { ch, sent, codes: [] };
    if (!sent) {
      if (!dropped.includes(ch)) dropped.push(ch);
    } else {
      // One shared state, so the codes are the same as textToCodes(text) for the whole text.
      for (const code of textToCodes(sent, {}, state)) {
        const kind: CodeKind = code === LTRS ? 'LTRS' : code === FIGS ? 'FIGS' : 'char';
        const label = kind !== 'char' ? kind : code === CR && sent === '\n' ? 'CR' : code === LF && sent === '\n' ? 'LF' : sent;
        const start = leadIn + codes.length * perCode;
        fc.codes.push(codes.length);
        codes.push({ code, bits: bitsOf(code), kind, label, char: chars.length, start, end: start + perCode });
      }
    }
    chars.push(fc);
  }
  return { text, chars, codes, dropped, duration: transmissionSeconds(codes.length), perCode };
}

/** Index of the code on the line `t` seconds after the burst starts, or -1 before and after. */
export function codeAt(flow: Flow, t: number): number {
  if (!flow.codes.length || t < flow.codes[0].start) return -1;
  const i = Math.floor((t - flow.codes[0].start) / flow.perCode);
  return i < flow.codes.length ? i : -1;
}

/** The text a TTY display shows once codes up to `upTo` (exclusive) are sent. */
export function sentText(flow: Flow, upTo: number): string {
  let out = '';
  for (let i = 0; i < Math.min(upTo, flow.codes.length); i++) {
    const c = flow.codes[i];
    if (c.kind !== 'char' || c.label === 'LF') continue;
    out += c.label === 'CR' ? ' ' : c.label;
  }
  return out;
}
