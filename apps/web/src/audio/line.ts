import workletUrl from './rx.worklet.ts?worker&url';
import type { FromWorklet, ToWorklet } from './rx.worklet.ts';
import type { RxEvent, RxSignal } from './rxCore.ts';
import { TxQueue, type Burst } from './txQueue.ts';
import { openMic } from './capture.ts';

export interface LineListener {
  onEvents?(events: RxEvent[], ctxNow: number): void;
  onSignal?(s: RxSignal): void;
  onBurst?(b: Burst, phase: 'scheduled' | 'start' | 'end'): void;
}

/** Self-echo tail after a transmission ends (steering tty-protocol.md). */
export const MUTE_TAIL = 0.2;

/**
 * The browser line engine (live-audio design): one AudioContext with the rx
 * worklet, optional microphone, a simulated-input path and the transmit queue.
 * Create it from a user gesture (autoplay policies).
 */
export class TtyLine {
  readonly ctx: AudioContext;
  private node!: AudioWorkletNode;
  private input!: GainNode;
  private tx!: TxQueue;
  private mic: { stream: MediaStream; src: MediaStreamAudioSourceNode } | null = null;
  private sims = new Set<AudioBufferSourceNode>();
  private listeners = new Set<LineListener>();
  private ready: Promise<void>;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ready = this.init();
  }

  private async init() {
    await this.ctx.audioWorklet.addModule(workletUrl);
    this.node = new AudioWorkletNode(this.ctx, 'tty-rx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    this.input = this.ctx.createGain();
    this.input.connect(this.node);
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.node.connect(sink).connect(this.ctx.destination);
    this.node.port.onmessage = (e: MessageEvent<FromWorklet>) => {
      const m = e.data;
      if (m.type === 'events') for (const l of this.listeners) l.onEvents?.(m.events, this.ctx.currentTime);
      else if (m.type === 'signal') for (const l of this.listeners) l.onSignal?.(m);
    };
    this.tx = new TxQueue(this.ctx, this.ctx.destination, (b, phase) => {
      for (const l of this.listeners) l.onBurst?.(b, phase);
    });
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  subscribe(l: LineListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private post(m: ToWorklet) {
    this.node.port.postMessage(m);
  }

  get outputLatency(): number {
    const c = this.ctx as AudioContext & { outputLatency?: number };
    return c.outputLatency || c.baseLatency || 0.05;
  }

  async startMic(deviceId?: string): Promise<{ warnings: string[]; label: string }> {
    await this.ready;
    await this.ctx.resume();
    this.stopMic();
    const { stream, warnings, label } = await openMic(deviceId);
    const src = this.ctx.createMediaStreamSource(stream);
    src.connect(this.input);
    this.mic = { stream, src };
    return { warnings, label };
  }

  stopMic(): void {
    if (!this.mic) return;
    this.mic.src.disconnect();
    for (const t of this.mic.stream.getTracks()) t.stop();
    this.mic = null;
  }

  get listening(): boolean {
    return this.mic !== null;
  }

  /**
   * Play audio as if it arrived on the line: it goes to the decoder and to the
   * speakers. Used by "Simulate incoming call"; needs no microphone (VT-2).
   */
  async playIncoming(samples: Float32Array, sampleRate: number, opts: { audible?: boolean; at?: number } = {}): Promise<{ start: number; end: number }> {
    await this.ready;
    await this.ctx.resume();
    const buf = this.ctx.createBuffer(1, samples.length, sampleRate);
    buf.getChannelData(0).set(samples);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.input);
    if (opts.audible ?? true) src.connect(this.ctx.destination);
    const start = Math.max(this.ctx.currentTime + 0.05, opts.at ?? 0);
    src.start(start);
    this.sims.add(src);
    src.onended = () => this.sims.delete(src);
    return { start, end: start + buf.duration };
  }

  /** Send text as tones. The receiver is muted for the burst plus output latency and a 200 ms tail (LA-3). */
  async send(text: string): Promise<Burst | null> {
    await this.ready;
    await this.ctx.resume();
    // The burst starts at least 50 ms in the future (TxQueue lead), and the mute
    // message is posted synchronously right after scheduling, so the worklet
    // knows about the mute before the first sample of our tones plays.
    const burst = this.tx.send(text);
    if (!burst) return null;
    this.post({ type: 'mute', from: burst.start, until: burst.end + this.outputLatency + MUTE_TAIL });
    return burst;
  }

  /** Seconds until the transmit queue is empty. */
  get txPending(): number {
    return this.tx ? this.tx.pending : 0;
  }

  get txBusyUntil(): number {
    return this.tx ? this.tx.busyUntil : 0;
  }

  /** New call: clear queued audio and reset the decoder. */
  hangUp(): void {
    this.tx?.clear();
    for (const s of this.sims) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sims.clear();
    if (this.node) this.post({ type: 'reset' });
  }

  async close(): Promise<void> {
    this.stopMic();
    this.hangUp();
    this.listeners.clear();
    await this.ctx.close();
  }
}
