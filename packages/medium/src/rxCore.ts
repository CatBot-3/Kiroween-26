import { TtyDecoder, type SignalState, type TtyEvent } from '@ghostline/modem';

/** Decoder events with times converted to AudioContext seconds. */
export type RxEvent = Exclude<TtyEvent, { kind: 'signal' }>;

export interface RxSignal {
  state: SignalState;
  mark: number;
  space: number;
  muted: boolean;
  ctxTime: number;
}

export interface RxOutput {
  events: RxEvent[];
  signal: RxSignal | null;
}

/**
 * Receive path shared by the AudioWorklet and tests (live-audio design).
 * - Runs the TTY decoder on each block.
 * - While a mute window covers the block, feeds silence instead of the input and
 *   drops every decoded event, so our own transmission is never decoded (LA-3).
 *   Shift state is kept because the decoder is not reset.
 * - Converts stream times to AudioContext time.
 */
export class RxCore {
  private readonly dec: TtyDecoder;
  private readonly zeros: Float32Array;
  private mutes: Array<[number, number]> = [];
  private streamStart: number | null = null;
  private lastSignal: RxSignal | null = null;

  readonly sampleRate: number;

  constructor(sampleRate: number, blockSize = 128) {
    this.sampleRate = sampleRate;
    this.dec = new TtyDecoder({ sampleRate, signalIntervalMs: 20 });
    this.zeros = new Float32Array(blockSize);
  }

  /** Add a mute window in AudioContext seconds. Overlapping windows merge. */
  mute(from: number, until: number): void {
    this.mutes.push([from, until]);
    this.mutes.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const m of this.mutes) {
      const last = merged[merged.length - 1];
      if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
      else merged.push([m[0], m[1]]);
    }
    this.mutes = merged;
  }

  /**
   * Playback is known to have ended (phone bridge: Twilio returned the last mark):
   * no mute window may last beyond `t`. Windows that start later are dropped.
   */
  endMuteAt(t: number): void {
    this.mutes = this.mutes.filter(([a]) => a < t).map(([a, b]) => [a, Math.min(b, t)] as [number, number]);
  }

  isMuted(ctxTime: number, duration = 0): boolean {
    for (const [a, b] of this.mutes) if (ctxTime < b && ctxTime + duration > a - 1e-9) return true;
    return false;
  }

  reset(): void {
    this.dec.reset();
    this.mutes = [];
    this.streamStart = null;
  }

  /** Process one block that starts at AudioContext time `ctxTime`. */
  process(input: Float32Array | undefined, ctxTime: number): RxOutput {
    const n = input?.length ?? this.zeros.length;
    if (this.streamStart === null) this.streamStart = ctxTime - this.dec.time;
    // Drop mute windows that ended more than a frame ago.
    while (this.mutes.length && this.mutes[0][1] <= ctxTime - 0.5) this.mutes.shift();
    const muted = this.isMuted(ctxTime, n / this.sampleRate);
    let block = input;
    if (!block || muted) block = n === this.zeros.length ? this.zeros : new Float32Array(n);
    const raw = this.dec.push(block);
    const offset = this.streamStart;
    const events: RxEvent[] = [];
    let signal: RxSignal | null = null;
    for (const e of raw) {
      if (e.kind === 'signal') {
        signal = { state: e.state, mark: e.mark, space: e.space, muted, ctxTime: offset + e.t };
        continue;
      }
      if (muted) continue;
      // An event that started inside a recent mute window belongs to our own tones.
      if (this.isMuted(offset + e.t0)) continue;
      if (e.kind === 'framing-error') events.push({ ...e, t0: offset + e.t0 });
      else events.push({ ...e, t0: offset + e.t0, t1: offset + e.t1 });
    }
    if (signal) this.lastSignal = signal;
    return { events, signal };
  }

  get signal(): RxSignal | null {
    return this.lastSignal;
  }
}
