import { normalizeForTty } from './normalize.ts';
import { CR, FIGS, LF, LTRS, charToCode, type Shift } from './tables.ts';

/**
 * Transmit stop bits. Decision 8 in docs/DECISIONS.md: 2 (default, pending owner),
 * matching minimodem's tdd mode until the minimodem cross-test confirms it.
 */
export const DEFAULT_STOP_BITS = 2;
export const MARK_HZ = 1400;
export const SPACE_HZ = 1800;
export const BIT_MS = 22;
/** Longest run of non-mode codes the encoder allows (MC-5). */
export const MAX_CODES_WITHOUT_MODE = 72;
export const DEFAULT_AMPLITUDE = 0.5;
export const DEFAULT_FADE_MS = 5;

export interface EncodeOptions {
  sampleRate: number;
  stopBits?: 1 | 1.5 | 2;
  /** Peak amplitude, default 0.5 (-6 dBFS). */
  amplitude?: number;
  markHz?: number;
  spaceHz?: number;
  bitMs?: number;
  /** Mark lead-in and tail with raised-cosine fade, default 5 ms. */
  fadeMs?: number;
  /** Resend FIGS after a space, for receivers that unshift on space. Default true. */
  unshiftOnSpace?: boolean;
}

export function checkSampleRate(sampleRate: number): void {
  if (!Number.isFinite(sampleRate) || sampleRate < 6000) {
    throw new RangeError(`sampleRate must be a finite number >= 6000 Hz, got ${sampleRate}`);
  }
}

/**
 * Shift state carried between calls of the code generator.
 * `shift === null` means the receiver's page is unknown (start of a transmission,
 * or after a space sent in FIGS when unshiftOnSpace is on): the next code is
 * preceded by an explicit mode code.
 */
export interface CodeState {
  shift: Shift | null;
  sinceMode: number;
}

export function newCodeState(): CodeState {
  return { shift: null, sinceMode: 0 };
}

/**
 * Convert text to Baudot codes with mode codes inserted:
 * - the first code of a transmission is a mode code (MC-5.1);
 * - a mode code precedes any character on the other page;
 * - the current mode code is repeated so no more than 72 non-mode codes run together (MC-5.2).
 * Text is normalized first; '\n' becomes CR LF.
 */
export function textToCodes(
  text: string,
  opts: { unshiftOnSpace?: boolean } = {},
  state: CodeState = newCodeState(),
): number[] {
  const unshiftOnSpace = opts.unshiftOnSpace ?? true;
  const norm = normalizeForTty(text).text;
  const codes: number[] = [];

  const emitMode = (shift: Shift) => {
    codes.push(shift === 'LTRS' ? LTRS : FIGS);
    state.shift = shift;
    state.sinceMode = 0;
  };
  const emit = (code: number, page: Shift | 'both') => {
    if (page !== 'both' && page !== state.shift) emitMode(page);
    else if (state.shift === null) emitMode('LTRS');
    else if (state.sinceMode >= MAX_CODES_WITHOUT_MODE) emitMode(state.shift);
    codes.push(code);
    state.sinceMode++;
  };

  for (const ch of norm) {
    if (ch === '\n') {
      emit(CR, 'both');
      emit(LF, 'both');
      continue;
    }
    const cc = charToCode(ch);
    if (!cc) continue; // unreachable: normalized text only holds TTY_CHARSET
    const wasFigs = state.shift === 'FIGS';
    emit(cc.code, cc.page);
    if (ch === ' ' && unshiftOnSpace && wasFigs) state.shift = null;
  }
  return codes;
}

/** Bits of one frame: start (0), 5 data bits LSB first, then stop (1). */
export function frameBits(code: number): number[] {
  const bits = [0];
  for (let i = 0; i < 5; i++) bits.push((code >> i) & 1);
  bits.push(1);
  return bits;
}

/** Phase-continuous FSK synthesizer state, shared across bursts by TtyEncoder. */
interface SynthState {
  phase: number;
}

function synthesize(codes: number[], opts: EncodeOptions, st: SynthState): Float32Array {
  checkSampleRate(opts.sampleRate);
  const fs = opts.sampleRate;
  const stopBits = opts.stopBits ?? DEFAULT_STOP_BITS;
  const amp = opts.amplitude ?? DEFAULT_AMPLITUDE;
  const markHz = opts.markHz ?? MARK_HZ;
  const spaceHz = opts.spaceHz ?? SPACE_HZ;
  const bitMs = opts.bitMs ?? BIT_MS;
  const fadeMs = opts.fadeMs ?? DEFAULT_FADE_MS;

  // Timeline of segments in milliseconds: [durationMs, isMark].
  const segs: Array<[number, boolean]> = [];
  if (fadeMs > 0) segs.push([fadeMs, true]);
  for (const code of codes) {
    for (let i = 0; i < 6; i++) segs.push([bitMs, i === 0 ? false : ((code >> (i - 1)) & 1) === 1]);
    segs.push([bitMs * stopBits, true]);
  }
  if (fadeMs > 0) segs.push([fadeMs, true]);

  let totalMs = 0;
  for (const [d] of segs) totalMs += d;
  const total = Math.round((totalMs * fs) / 1000);
  const out = new Float32Array(total);
  const fadeN = Math.round((fadeMs * fs) / 1000);
  const wMark = (2 * Math.PI * markHz) / fs;
  const wSpace = (2 * Math.PI * spaceHz) / fs;
  const TWO_PI = 2 * Math.PI;

  let phase = st.phase;
  let tMs = 0;
  let n = 0;
  for (const [d, isMark] of segs) {
    tMs += d;
    // Edges from cumulative time: rounding never accumulates (MC-6.1).
    const end = Math.round((tMs * fs) / 1000);
    const w = isMark ? wMark : wSpace;
    for (; n < end; n++) {
      let g = amp;
      if (n < fadeN) g *= 0.5 - 0.5 * Math.cos((Math.PI * (n + 0.5)) / fadeN);
      else if (n >= total - fadeN) g *= 0.5 - 0.5 * Math.cos((Math.PI * (total - n - 0.5)) / fadeN);
      out[n] = g * Math.sin(phase);
      phase += w;
      if (phase >= TWO_PI) phase -= TWO_PI;
    }
  }
  st.phase = phase;
  return out;
}

/** Render Baudot codes as one TTY transmission (no mode codes added). */
export function encodeCodes(codes: number[], opts: EncodeOptions): Float32Array {
  return synthesize(codes, opts, { phase: 0 });
}

/** Normalize, add mode codes and render text as one TTY transmission. */
export function encodeText(text: string, opts: EncodeOptions): Float32Array {
  return encodeCodes(textToCodes(text, { unshiftOnSpace: opts.unshiftOnSpace }), opts);
}

/**
 * Streaming encoder: keeps shift state, the mode-code counter and the oscillator
 * phase between calls, so a reply sent in pieces is still one continuous-phase
 * signal and mode codes are not repeated needlessly. Each call returns a complete
 * faded burst. Call reset() at the start of a new transmission.
 */
export class TtyEncoder {
  private readonly opts: EncodeOptions;
  private codeState: CodeState = newCodeState();
  private synth: SynthState = { phase: 0 };

  constructor(opts: EncodeOptions) {
    checkSampleRate(opts.sampleRate);
    this.opts = { ...opts };
  }

  get sampleRate(): number {
    return this.opts.sampleRate;
  }

  /** Codes that encode(text) would send now, without changing state. */
  peekCodes(text: string): number[] {
    return textToCodes(text, this.opts, { ...this.codeState });
  }

  encode(text: string): Float32Array {
    const codes = textToCodes(text, this.opts, this.codeState);
    if (codes.length === 0) return new Float32Array(0);
    return synthesize(codes, this.opts, this.synth);
  }

  reset(): void {
    this.codeState = newCodeState();
    this.synth = { phase: 0 };
  }
}

/** Duration in seconds of a transmission of `codeCount` codes. */
export function transmissionSeconds(codeCount: number, opts: Partial<EncodeOptions> = {}): number {
  const bitMs = opts.bitMs ?? BIT_MS;
  const stop = opts.stopBits ?? DEFAULT_STOP_BITS;
  const fade = opts.fadeMs ?? DEFAULT_FADE_MS;
  return (codeCount * bitMs * (6 + stop) + 2 * fade) / 1000;
}
