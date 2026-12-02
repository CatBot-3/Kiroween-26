import { TtyEncoder } from '@ghostline/modem';

/** Earliest start for a new burst: never before `now + lead`, never overlapping the queue. */
export function nextStart(now: number, queueEnd: number, lead = 0.05): number {
  return Math.max(now + lead, queueEnd);
}

export interface Burst {
  text: string;
  start: number;
  end: number;
}

/**
 * Plays TTY bursts back to back on an AudioContext (LA-7.4). The encoder keeps
 * shift state across bursts and is reset after 1 s of idle, so each new
 * transmission starts with a mode code (MC-5.1).
 */
export class TxQueue {
  private enc: TtyEncoder;
  private queueEnd = 0;
  private sources = new Set<AudioBufferSourceNode>();

  private readonly ctx: BaseAudioContext;
  private readonly destination: AudioNode;
  private readonly onBurst: (b: Burst, phase: 'scheduled' | 'start' | 'end') => void;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    onBurst: (b: Burst, phase: 'scheduled' | 'start' | 'end') => void,
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.onBurst = onBurst;
    this.enc = new TtyEncoder({ sampleRate: ctx.sampleRate });
  }

  /** Seconds of audio still queued. */
  get pending(): number {
    return Math.max(0, this.queueEnd - this.ctx.currentTime);
  }

  get busyUntil(): number {
    return this.queueEnd;
  }

  /** Time at which a burst sent now would start (for posting the mute first). */
  peekStart(): number {
    return nextStart(this.ctx.currentTime, this.queueEnd);
  }

  send(text: string): Burst | null {
    const now = this.ctx.currentTime;
    if (now - this.queueEnd > 1) this.enc.reset();
    const samples = this.enc.encode(text);
    if (samples.length === 0) return null;
    const buf = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buf.getChannelData(0).set(samples);
    const start = nextStart(now, this.queueEnd);
    const end = start + buf.duration;
    const burst: Burst = { text, start, end };
    this.onBurst(burst, 'scheduled');
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.destination);
    src.onended = () => {
      this.sources.delete(src);
      this.onBurst(burst, 'end');
    };
    src.start(start);
    this.sources.add(src);
    this.queueEnd = end;
    const delayMs = Math.max(0, (start - now) * 1000);
    setTimeout(() => this.onBurst(burst, 'start'), delayMs);
    return burst;
  }

  /** Stop everything queued (used on hang-up). */
  clear(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.queueEnd = this.ctx.currentTime;
    this.enc.reset();
  }
}
