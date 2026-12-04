// One damped story position for the whole home page (site-polish SP-3.1). The page's scroll
// sets a target (keyframe index plus progress); every frame the shown position moves a fraction
// of the way to it, so a stepped mouse wheel never makes the model jump. The 3D stage and the
// beats' DOM states both follow the shown position. It lives in the main chunk, so it also runs
// without WebGL. Scroll stays native: nothing here intercepts input.

/** Time constant of the approach (s): after 0.12 s about 63% of a gap is closed. */
export const TAU = 0.12;
/** A gap wider than this (in keyframes) is closed at once to this, so an anchor jump does not replay the story. */
export const MAX_GAP = 1.2;
/** Closer than this, the shown position is the target and the clock sleeps. */
export const SETTLE = 0.0005;

/** One frame of the approach, independent of the frame rate and never past the target. */
export function damp(pos: number, target: number, dt: number, tau = TAU, maxGap = MAX_GAP): number {
  let p = pos;
  const gap = target - p;
  if (Math.abs(gap) > maxGap) p = target - Math.sign(gap) * maxGap;
  if (!(dt > 0)) return p;
  return p + (target - p) * (1 - Math.exp(-dt / tau));
}

export interface StoryFrame {
  /** Shown (damped) story position. */
  pos: number;
  /** Where scrolling points to. */
  target: number;
  settled: boolean;
}

export class StoryClock {
  pos = 0;
  target = 0;
  settled = true;
  private started = false;
  private last = 0;
  private raf = 0;
  private readonly subs = new Set<(f: StoryFrame) => void>();
  private readonly measure: () => number;
  private readonly instant: () => boolean;

  /**
   * `measure` returns the target story position (it reads the layout); `instant` says when to
   * skip damping (reduced motion).
   */
  constructor(measure: () => number, instant: () => boolean) {
    this.measure = measure;
    this.instant = instant;
  }

  subscribe(fn: (f: StoryFrame) => void): () => void {
    this.subs.add(fn);
    fn({ pos: this.pos, target: this.target, settled: this.settled });
    return () => this.subs.delete(fn);
  }

  /** Schedule a frame (scroll, resize, layout or mode change). */
  wake = (): void => {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    const target = this.measure();
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.target = target;
    if (!this.started || this.instant()) {
      this.pos = target;
      this.started = true;
    } else {
      this.pos = damp(this.pos, target, dt);
    }
    this.settled = Math.abs(target - this.pos) < SETTLE;
    if (this.settled) this.pos = target;
    const f = { pos: this.pos, target, settled: this.settled };
    for (const s of this.subs) s(f);
    if (this.settled) this.last = 0;
    else {
      this.last = now;
      this.wake();
    }
  };
}
