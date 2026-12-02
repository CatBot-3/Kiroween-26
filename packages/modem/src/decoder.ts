import { bandpass, type Cascade } from './biquad.ts';
import { BIT_MS, MARK_HZ, SPACE_HZ, checkSampleRate } from './encoder.ts';
import { FIGS, LTRS, SPACE, codeToChar, type Shift } from './tables.ts';

export type SignalState = 'silence' | 'tone' | 'voice';

export type TtyEvent =
  | { kind: 'char'; char: string; code: number; shift: Shift; t0: number; t1: number; confidence: number }
  | { kind: 'shift'; shift: Shift; code: number; t0: number; t1: number; confidence: number }
  | { kind: 'framing-error'; t0: number }
  | { kind: 'signal'; state: SignalState; mark: number; space: number; t: number };

export type CharEvent = Extract<TtyEvent, { kind: 'char' }>;

export interface DecoderOptions {
  sampleRate: number;
  markHz?: number;
  spaceHz?: number;
  bitMs?: number;
  /** Correlator window, default 5 ms. */
  windowMs?: number;
  /** Minimum tone purity for a frame, default 0.6. */
  purityThreshold?: number;
  /** Tone energy must exceed the noise floor by this many dB, default 10. */
  silenceMarginDb?: number;
  /** Absolute floor for tone power per sample (full scale = 0.5), default 1e-9. */
  absoluteFloor?: number;
  /** Consecutive space needed for a start bit, default 3 ms. */
  startRunMs?: number;
  /** Interval between signal events, default 20 ms; 0 disables them. */
  signalIntervalMs?: number;
  /**
   * Return to LTRS after a space code (MC-11.7, decision 17). Default true, as in
   * minimodem and TTYs that unshift on space. Set false for a sender known not to unshift.
   */
  unshiftOnSpace?: boolean;
}

const IDLE = 0;
const FRAME = 1;
const FLOOR_BLOCKS = 200; // 200 blocks x 10 ms = 2 s

/**
 * Streaming US TTY decoder. Push audio in blocks of any size (for example the
 * 128-sample AudioWorklet quantum); each call returns the events completed by
 * that block. No allocation per sample: all buffers are created here.
 */
export class TtyDecoder {
  readonly sampleRate: number;
  private readonly N: number;
  private readonly wm: number;
  private readonly ws: number;
  private readonly bp: Cascade;
  private readonly delay: number;
  private readonly bitSamples: number;
  private readonly purityThreshold: number;
  private readonly marginLin: number;
  private readonly absFloor: number;
  private readonly startRun: number;
  private readonly hop: number;
  private readonly signalEvery: number;
  private readonly unshiftOnSpace: boolean;

  // Correlator ring buffers and running sums.
  private readonly rIm: Float64Array;
  private readonly rQm: Float64Array;
  private readonly rIs: Float64Array;
  private readonly rQs: Float64Array;
  private readonly rE: Float64Array;
  private ri = 0;
  private sIm = 0;
  private sQm = 0;
  private sIs = 0;
  private sQs = 0;
  private sE = 0;
  private pm = 0;
  private ps = 0;
  private sinceRecompute = 0;

  // Noise floor: minima of residual power per 10 ms block, over 2 s.
  private readonly floorBlocks: Float64Array;
  private fbi = 0;
  private blockMin = Infinity;
  private hopsInBlock = 0;
  private nextHop: number;
  private floor = 0;

  // Framer.
  private n = 0; // samples consumed
  private state = IDLE;
  private runLen = 0;
  private runStart = 0;
  private prevSilent = true;
  private needMark = false;
  private anchor = 0; // delayed-domain sample index where the start bit begins
  private curBit = 0;
  private accD = 0;
  private accP = 0;
  private accN = 0;
  private readonly bitMean = new Float64Array(7);
  private readonly bitPurity = new Float64Array(7);
  private shift: Shift = 'LTRS';

  // Signal events.
  private nextSignal: number;
  private lastState: SignalState = 'silence';
  private lastMark = 0;
  private lastSpace = 0;

  constructor(opts: DecoderOptions) {
    checkSampleRate(opts.sampleRate);
    const fs = (this.sampleRate = opts.sampleRate);
    this.N = Math.max(8, Math.round(((opts.windowMs ?? 5) * fs) / 1000));
    this.wm = (2 * Math.PI * (opts.markHz ?? MARK_HZ)) / fs;
    this.ws = (2 * Math.PI * (opts.spaceHz ?? SPACE_HZ)) / fs;
    this.bp = bandpass(fs, 1000, 2200, 2);
    this.delay = (this.N - 1) / 2 + this.bp.groupDelaySamples(fs, 1600);
    this.bitSamples = ((opts.bitMs ?? BIT_MS) * fs) / 1000;
    this.purityThreshold = opts.purityThreshold ?? 0.6;
    this.marginLin = Math.pow(10, (opts.silenceMarginDb ?? 10) / 10);
    this.absFloor = opts.absoluteFloor ?? 1e-9;
    this.startRun = Math.max(1, Math.round(((opts.startRunMs ?? 3) * fs) / 1000));
    this.hop = fs / 1000;
    this.nextHop = this.hop;
    const sig = opts.signalIntervalMs ?? 20;
    this.signalEvery = sig > 0 ? (sig * fs) / 1000 : Infinity;
    this.unshiftOnSpace = opts.unshiftOnSpace ?? true;
    this.nextSignal = this.signalEvery;
    this.rIm = new Float64Array(this.N);
    this.rQm = new Float64Array(this.N);
    this.rIs = new Float64Array(this.N);
    this.rQs = new Float64Array(this.N);
    this.rE = new Float64Array(this.N);
    this.floorBlocks = new Float64Array(FLOOR_BLOCKS).fill(Infinity);
  }

  /** Seconds of audio consumed so far. */
  get time(): number {
    return this.n / this.sampleRate;
  }

  /** Current Baudot page. */
  get currentShift(): Shift {
    return this.shift;
  }

  push(samples: Float32Array): TtyEvent[] {
    const events: TtyEvent[] = [];
    const N = this.N;
    const len = samples.length;
    for (let i = 0; i < len; i++) {
      let x = samples[i];
      if (x !== x) x = 0; // NaN guard
      const y = this.bp.process(x);

      // Quadrature products against the two tones, absolute phase reference.
      const cm = Math.cos(this.pm), sm = Math.sin(this.pm);
      const cs = Math.cos(this.ps), ss = Math.sin(this.ps);
      this.pm += this.wm;
      if (this.pm > 6.283185307179586) this.pm -= 6.283185307179586;
      this.ps += this.ws;
      if (this.ps > 6.283185307179586) this.ps -= 6.283185307179586;
      const im = y * cm, qm = y * sm, is = y * cs, qs = y * ss, e = y * y;
      const r = this.ri;
      this.sIm += im - this.rIm[r];
      this.sQm += qm - this.rQm[r];
      this.sIs += is - this.rIs[r];
      this.sQs += qs - this.rQs[r];
      this.sE += e - this.rE[r];
      this.rIm[r] = im;
      this.rQm[r] = qm;
      this.rIs[r] = is;
      this.rQs[r] = qs;
      this.rE[r] = e;
      this.ri = r + 1 === N ? 0 : r + 1;
      if (++this.sinceRecompute >= this.sampleRate) this.recompute();

      const Pm = (2 * (this.sIm * this.sIm + this.sQm * this.sQm)) / N;
      const Ps = (2 * (this.sIs * this.sIs + this.sQs * this.sQs)) / N;
      const E = this.sE > 0 ? this.sE : 0;
      const tone = Pm + Ps;
      const purity = E > 0 ? Math.min(1, tone / E) : 0;
      const d = tone > 0 ? (Pm - Ps) / tone : 0;
      const silent = tone / N < Math.max(this.floor * this.marginLin, this.absFloor);

      const n = this.n++;

      // Noise floor bookkeeping every 1 ms hop.
      if (n + 1 >= this.nextHop) {
        this.nextHop += this.hop;
        const resid = E - tone > 0 ? (E - tone) / N : 0;
        if (resid < this.blockMin) this.blockMin = resid;
        if (++this.hopsInBlock >= 10) {
          this.floorBlocks[this.fbi] = this.blockMin;
          this.fbi = this.fbi + 1 === FLOOR_BLOCKS ? 0 : this.fbi + 1;
          this.blockMin = Infinity;
          this.hopsInBlock = 0;
          let f = Infinity;
          for (let k = 0; k < FLOOR_BLOCKS; k++) if (this.floorBlocks[k] < f) f = this.floorBlocks[k];
          this.floor = f === Infinity ? 0 : f;
        }
      }

      // Signal events for the UI.
      if (n + 1 >= this.nextSignal) {
        this.nextSignal += this.signalEvery;
        const st: SignalState = silent ? 'silence' : purity >= this.purityThreshold ? 'tone' : 'voice';
        this.lastState = st;
        this.lastMark = silent ? 0 : Math.sqrt((2 * Pm) / N / N);
        this.lastSpace = silent ? 0 : Math.sqrt((2 * Ps) / N / N);
        events.push({
          kind: 'signal',
          state: st,
          mark: this.lastMark,
          space: this.lastSpace,
          t: Math.max(0, (n - this.delay) / this.sampleRate),
        });
      }

      if (this.state === IDLE) {
        if (silent || d >= 0) {
          this.runLen = 0;
          this.needMark = false;
          this.prevSilent = silent;
          continue;
        }
        if (this.needMark) continue;
        if (this.runLen === 0) {
          this.runStart = n;
          this.startedFromSilence = this.prevSilent;
        }
        this.runLen++;
        this.prevSilent = false;
        if (this.runLen >= this.startRun) {
          // Purity is checked on the start bit's middle half (closeBit), not on
          // this run: the run begins inside the mark-to-space transition, where
          // purity dips to about 0.5 even for a clean tone.
          // From silence the window fills from one side, so d turns negative about
          // half a window earlier than at a mark-to-space edge.
          this.anchor = this.startedFromSilence ? this.runStart + (N - 1) / 2 : this.runStart;
          this.state = FRAME;
          this.curBit = 0;
          this.accD = this.accP = this.accN = 0;
          this.runLen = 0;
        }
        continue;
      }

      // FRAME: accumulate the middle half of each bit.
      const pos = (n - this.anchor) / this.bitSamples;
      const k = Math.floor(pos);
      if (k > this.curBit) {
        if (!this.closeBit(events)) continue;
        if (this.state !== FRAME) continue;
      }
      const frac = pos - k;
      if (k === this.curBit && frac >= 0.25 && frac < 0.75) {
        this.accD += d;
        this.accP += purity;
        this.accN++;
      } else if (k === this.curBit && frac >= 0.75 && this.accN > 0) {
        if (!this.closeBit(events)) continue;
      }
    }
    return events;
  }

  private startedFromSilence = false;

  /** Finish the current bit. Returns false if the frame was abandoned. */
  private closeBit(events: TtyEvent[]): boolean {
    const b = this.curBit;
    this.bitMean[b] = this.accN > 0 ? this.accD / this.accN : 0;
    this.bitPurity[b] = this.accN > 0 ? this.accP / this.accN : 0;
    this.accD = this.accP = this.accN = 0;
    this.curBit = b + 1;
    if (b === 0 && (this.bitMean[0] >= 0 || this.bitPurity[0] < this.purityThreshold)) {
      // False start: the start bit was not a clean space tone (MC-4.3).
      this.state = IDLE;
      this.needMark = true;
      return false;
    }
    if (b < 6) return true;

    // Stop bit closed: decide the frame.
    this.state = IDLE;
    this.runLen = 0;
    const t0 = (this.anchor - this.delay) / this.sampleRate;
    let purity = 0;
    for (let i = 0; i < 7; i++) purity += this.bitPurity[i];
    purity /= 7;
    if (this.bitMean[6] <= 0 || purity < this.purityThreshold) {
      events.push({ kind: 'framing-error', t0 });
      this.needMark = true;
      return false;
    }
    let code = 0;
    let conf = 1;
    for (let i = 0; i < 7; i++) {
      const a = Math.abs(this.bitMean[i]);
      if (a < conf) conf = a;
      if (i >= 1 && i <= 5 && this.bitMean[i] > 0) code |= 1 << (i - 1);
    }
    const t1 = t0 + (7 * this.bitSamples) / this.sampleRate;
    if (code === LTRS || code === FIGS) {
      this.shift = code === LTRS ? 'LTRS' : 'FIGS';
      events.push({ kind: 'shift', shift: this.shift, code, t0, t1, confidence: conf });
    } else {
      events.push({ kind: 'char', char: codeToChar(code, this.shift), code, shift: this.shift, t0, t1, confidence: conf });
      // Unshift on space: the event keeps the page it was read on; the next code is read as letters.
      if (code === SPACE && this.unshiftOnSpace) this.shift = 'LTRS';
    }
    return false;
  }

  private recompute(): void {
    this.sinceRecompute = 0;
    let a = 0, b = 0, c = 0, d = 0, e = 0;
    for (let i = 0; i < this.N; i++) {
      a += this.rIm[i];
      b += this.rQm[i];
      c += this.rIs[i];
      d += this.rQs[i];
      e += this.rE[i];
    }
    this.sIm = a;
    this.sQm = b;
    this.sIs = c;
    this.sQs = d;
    this.sE = e;
  }

  /** Feed enough silence to finish any frame in progress, and return its events. */
  flush(): TtyEvent[] {
    const pad = Math.ceil(this.delay + 7 * this.bitSamples + this.N);
    return this.push(new Float32Array(pad)).filter((e) => e.kind !== 'signal');
  }

  /** Back to the initial state (LTRS, idle, empty buffers). */
  reset(): void {
    this.bp.reset();
    this.rIm.fill(0);
    this.rQm.fill(0);
    this.rIs.fill(0);
    this.rQs.fill(0);
    this.rE.fill(0);
    this.ri = 0;
    this.sIm = this.sQm = this.sIs = this.sQs = this.sE = 0;
    this.pm = this.ps = 0;
    this.sinceRecompute = 0;
    this.floorBlocks.fill(Infinity);
    this.fbi = 0;
    this.blockMin = Infinity;
    this.hopsInBlock = 0;
    this.nextHop = this.hop;
    this.floor = 0;
    this.n = 0;
    this.state = IDLE;
    this.runLen = 0;
    this.prevSilent = true;
    this.needMark = false;
    this.shift = 'LTRS';
    this.nextSignal = this.signalEvery;
    this.lastState = 'silence';
  }

  /** Last classifier output, for meters that poll. */
  get signal(): { state: SignalState; mark: number; space: number } {
    return { state: this.lastState, mark: this.lastMark, space: this.lastSpace };
  }
}

/** Decode a whole buffer in one call (batch mode). */
export function decodeSamples(samples: Float32Array, opts: DecoderOptions): TtyEvent[] {
  const dec = new TtyDecoder({ signalIntervalMs: 0, ...opts });
  return [...dec.push(samples), ...dec.flush()];
}
