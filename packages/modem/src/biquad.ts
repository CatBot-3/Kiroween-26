/**
 * Second-order IIR section (RBJ Audio EQ Cookbook formulas), Direct Form I.
 * State is scalar fields, so process() never allocates.
 */
export class Biquad {
  private b0: number;
  private b1: number;
  private b2: number;
  private a1: number;
  private a2: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  private constructor(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number) {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }

  static lowpass(fs: number, f0: number, q = Math.SQRT1_2): Biquad {
    const w = (2 * Math.PI * f0) / fs;
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    return new Biquad((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  static highpass(fs: number, f0: number, q = Math.SQRT1_2): Biquad {
    const w = (2 * Math.PI * f0) / fs;
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    return new Biquad((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  reset(): void {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }

  /** Complex response at frequency f: [re, im]. */
  response(fs: number, f: number): [number, number] {
    const w = (2 * Math.PI * f) / fs;
    const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const nr = this.b0 + this.b1 * c1 + this.b2 * c2;
    const ni = -(this.b1 * s1 + this.b2 * s2);
    const dr = 1 + this.a1 * c1 + this.a2 * c2;
    const di = -(this.a1 * s1 + this.a2 * s2);
    const den = dr * dr + di * di;
    return [(nr * dr + ni * di) / den, (ni * dr - nr * di) / den];
  }
}

/** A cascade of biquads. */
export class Cascade {
  readonly stages: Biquad[];
  constructor(stages: Biquad[]) {
    this.stages = stages;
  }
  process(x: number): number {
    let y = x;
    for (let i = 0; i < this.stages.length; i++) y = this.stages[i].process(y);
    return y;
  }
  reset(): void {
    for (const s of this.stages) s.reset();
  }
  /** Group delay in samples at frequency f, by numeric differentiation of the phase. */
  groupDelaySamples(fs: number, f: number): number {
    const df = 1;
    const phase = (freq: number) => {
      let p = 0;
      for (const s of this.stages) {
        const [re, im] = s.response(fs, freq);
        p += Math.atan2(im, re);
      }
      return p;
    };
    let dp = phase(f + df) - phase(f - df);
    while (dp > Math.PI) dp -= 2 * Math.PI;
    while (dp < -Math.PI) dp += 2 * Math.PI;
    const dw = (2 * Math.PI * (2 * df)) / fs;
    return -dp / dw;
  }
}

/** Band-pass made of `order` high-pass and `order` low-pass sections. */
export function bandpass(fs: number, lowHz: number, highHz: number, order = 2): Cascade {
  const stages: Biquad[] = [];
  for (let i = 0; i < order; i++) stages.push(Biquad.highpass(fs, lowHz));
  for (let i = 0; i < order; i++) stages.push(Biquad.lowpass(fs, Math.min(highHz, fs * 0.45)));
  return new Cascade(stages);
}
