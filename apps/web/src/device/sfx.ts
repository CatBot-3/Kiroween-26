// Device sounds for the 3D TTY (tty-3d T3-3), synthesized here: no recorded or third-party files.
// They are the mechanical sounds a real desk TTY and telephone make. Real TTYs have no
// confirmation beeps (their users often cannot hear them), so none are made up here.
// Every sound keeps its energy away from the TTY tones (1400 and 1800 Hz) so it cannot be
// decoded as a character; sfx.test.ts runs the GhostLine decoder over each one.

export type SoundName = 'keyDown' | 'keyUp' | 'switchOn' | 'switchOff' | 'printerLine' | 'ring' | 'handsetDown' | 'handsetUp';

/** Deterministic PRNG (mulberry32), so each sound is the same on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const onePole = (fc: number, sr: number) => 1 - Math.exp((-2 * Math.PI * fc) / sr);

/** Noise burst with exponential decay, band-limited by one-pole high- and low-pass filters. */
function addNoise(out: Float32Array, sr: number, o: { at: number; amp: number; tau: number; hp?: number; lp?: number; seed: number; len?: number }) {
  const r = rng(o.seed);
  const start = Math.round(o.at * sr);
  const n = Math.min(out.length - start, Math.round((o.len ?? o.tau * 7) * sr));
  const aHp = o.hp ? onePole(o.hp, sr) : 0;
  const aLp = o.lp ? onePole(o.lp, sr) : 1;
  let lpHp = 0;
  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < n; i++) {
    let x = r() * 2 - 1;
    if (o.hp) {
      lpHp += aHp * (x - lpHp);
      x -= lpHp;
    }
    lp1 += aLp * (x - lp1);
    lp2 += aLp * (lp1 - lp2);
    out[start + i] += lp2 * o.amp * Math.exp(-i / (o.tau * sr));
  }
}

/** Damped sine (a resonance of a plastic part). */
function addRing(out: Float32Array, sr: number, o: { at: number; amp: number; f: number; tau: number; f1?: number }) {
  const start = Math.round(o.at * sr);
  const n = Math.min(out.length - start, Math.round(o.tau * 8 * sr));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const f = o.f1 === undefined ? o.f : o.f + (o.f1 - o.f) * (i / n);
    ph += (2 * Math.PI * f) / sr;
    out[start + i] += Math.sin(ph) * o.amp * Math.exp(-i / (o.tau * sr)) * Math.min(1, i / (0.0004 * sr));
  }
}

/** Wide notch filters (Q 1.2) at the mark and space frequencies, 1400 and 1800 Hz. */
function bandStop(out: Float32Array, sr: number): Float32Array {
  for (const f0 of [1400, 1800]) {
    const w0 = (2 * Math.PI * f0) / sr;
    const q = 1.2;
    const alpha = Math.sin(w0) / (2 * q);
    const b0 = 1;
    const b1 = -2 * Math.cos(w0);
    const b2 = 1;
    const a0 = 1 + alpha;
    const a1 = -2 * Math.cos(w0);
    const a2 = 1 - alpha;
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      out[i] = y;
    }
  }
  return out;
}

function normalize(out: Float32Array, peak: number): Float32Array {
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / m;
  // Short fade at the end so no buffer stops on a click of its own.
  const fade = Math.min(out.length, 64);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

const buf = (sr: number, seconds: number) => new Float32Array(Math.round(sr * seconds));

/** Key press: the switch contact, then the keycap bottoming out on the plate. */
export function renderKeyDown(sr: number, variant = 0): Float32Array {
  const r = rng(101 + variant);
  const out = buf(sr, 0.05);
  addNoise(out, sr, { at: 0, amp: 1, tau: 0.0012, hp: 3000, lp: 9000, seed: 11 + variant });
  const bottom = 0.004 + r() * 0.002;
  addRing(out, sr, { at: bottom, amp: 0.55, f: 150 + r() * 40, tau: 0.009 });
  addNoise(out, sr, { at: bottom, amp: 0.5, tau: 0.004, lp: 900, seed: 21 + variant });
  addRing(out, sr, { at: bottom, amp: 0.12, f: 2900 + r() * 400, tau: 0.002 });
  return normalize(bandStop(out, sr), 0.5);
}

/** Key release: lighter tick as the cap returns. */
export function renderKeyUp(sr: number, variant = 0): Float32Array {
  const out = buf(sr, 0.03);
  addNoise(out, sr, { at: 0, amp: 1, tau: 0.0009, hp: 3500, lp: 10000, seed: 31 + variant });
  addRing(out, sr, { at: 0.001, amp: 0.3, f: 210 + variant * 9, tau: 0.004 });
  return normalize(bandStop(out, sr), 0.22);
}

/** Rocker switch: a snap and a smaller bounce; "off" is a little lower. */
export function renderSwitch(sr: number, on: boolean): Float32Array {
  const out = buf(sr, 0.07);
  const k = on ? 1 : 0.85;
  addNoise(out, sr, { at: 0, amp: 1, tau: 0.0015, hp: 2200, lp: 8000, seed: on ? 41 : 42 });
  addRing(out, sr, { at: 0, amp: 0.6, f: 620 * k, tau: 0.006 });
  addRing(out, sr, { at: 0, amp: 0.5, f: 120 * k, tau: 0.012 });
  addNoise(out, sr, { at: 0.007, amp: 0.35, tau: 0.001, hp: 2500, lp: 8000, seed: on ? 43 : 44 });
  return normalize(bandStop(out, sr), 0.6);
}

/** Thermal printer, one line: stepper-motor buzz under the paper feed, with a soft start and stop. */
export function renderPrinterLine(sr: number, variant = 0): Float32Array {
  const dur = 0.28;
  const out = buf(sr, dur);
  const step = 430 + variant * 6;
  // Pulse train (each motor step is a short damped knock), low-passed hard.
  let next = 0.006;
  while (next < dur - 0.03) {
    addRing(out, sr, { at: next, amp: 0.5, f: 260, tau: 0.0007 });
    next += 1 / step;
  }
  const lp = onePole(1000, sr);
  let a = 0;
  let b = 0;
  for (let i = 0; i < out.length; i++) {
    a += lp * (out[i] - a);
    b += lp * (a - b);
    out[i] = b;
  }
  addNoise(out, sr, { at: 0, amp: 0.05, tau: dur, hp: 2600, lp: 7000, seed: 51 + variant, len: dur });
  // Print-head tick at the start of the line.
  addNoise(out, sr, { at: 0, amp: 0.08, tau: 0.001, hp: 3000, seed: 61 + variant });
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    out[i] *= Math.min(1, t / 0.012) * Math.min(1, (dur - t) / 0.03);
  }
  return normalize(bandStop(out, sr), 0.3);
}

/**
 * One ring of an electronic telephone ringer: 2 s of a warble alternating 16 times a second between
 * 680 and 860 Hz. Odd harmonics only, so nothing lands on 1400 or 1800 Hz.
 */
export function renderRing(sr: number): Float32Array {
  const dur = 2;
  const out = buf(sr, dur);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const f = Math.floor(t * 32) % 2 === 0 ? 680 : 860;
    ph += (2 * Math.PI * f) / sr;
    const v = Math.sin(ph) + Math.sin(3 * ph) / 3 + Math.sin(5 * ph) / 5;
    out[i] = v * Math.min(1, t / 0.01) * Math.min(1, (dur - t) / 0.04);
  }
  return normalize(bandStop(out, sr), 0.32);
}

/** Handset set into the rubber cups: two soft thuds (one per cap) and a plastic tick. */
export function renderHandsetDown(sr: number): Float32Array {
  const out = buf(sr, 0.2);
  for (const [at, amp, seed] of [
    [0, 1, 71],
    [0.028, 0.7, 72],
  ] as const) {
    addRing(out, sr, { at, amp, f: 95, f1: 70, tau: 0.03 });
    addNoise(out, sr, { at, amp: amp * 0.6, tau: 0.012, lp: 500, seed });
    addNoise(out, sr, { at, amp: amp * 0.15, tau: 0.0008, hp: 3000, seed: seed + 10 });
  }
  return normalize(bandStop(out, sr), 0.55);
}

/** Handset lifted out of the cups: the rubber lets go. */
export function renderHandsetUp(sr: number): Float32Array {
  const out = buf(sr, 0.12);
  addNoise(out, sr, { at: 0, amp: 1, tau: 0.018, lp: 700, seed: 81 });
  addRing(out, sr, { at: 0.004, amp: 0.4, f: 140, f1: 230, tau: 0.015 });
  addNoise(out, sr, { at: 0.002, amp: 0.1, tau: 0.001, hp: 3500, seed: 82 });
  return normalize(bandStop(out, sr), 0.3);
}

export const KEY_VARIANTS = 4;

/** Render every sound at a sample rate (variants of the key and printer sounds). */
export function renderAll(sr: number): Record<SoundName, Float32Array[]> {
  const v = (f: (i: number) => Float32Array, n: number) => Array.from({ length: n }, (_, i) => f(i));
  return {
    keyDown: v((i) => renderKeyDown(sr, i), KEY_VARIANTS),
    keyUp: v((i) => renderKeyUp(sr, i), KEY_VARIANTS),
    switchOn: [renderSwitch(sr, true)],
    switchOff: [renderSwitch(sr, false)],
    printerLine: v((i) => renderPrinterLine(sr, i), 3),
    ring: [renderRing(sr)],
    handsetDown: [renderHandsetDown(sr)],
    handsetUp: [renderHandsetUp(sr)],
  };
}

/** Sounds that would play while tones are being received; muted while the microphone is live (T3-3.3). */
const DURING_RECEIVE: ReadonlySet<SoundName> = new Set(['printerLine', 'ring']);

/** Plays device sounds on its own AudioContext. Created lazily on the first sound (a user gesture). */
export class DeviceSounds {
  enabled = true;
  /** Set while the microphone is capturing: sounds that coincide with reception are dropped. */
  micLive = false;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private buffers: Record<SoundName, AudioBuffer[]> | null = null;
  private counter = 0;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
    if (!Ctor) return null;
    const ctx = new Ctor();
    const gain = ctx.createGain();
    gain.gain.value = 0.8;
    gain.connect(ctx.destination);
    const raw = renderAll(ctx.sampleRate);
    const toBuf = (a: Float32Array) => {
      const b = ctx.createBuffer(1, a.length, ctx.sampleRate);
      b.copyToChannel(a as Float32Array<ArrayBuffer>, 0);
      return b;
    };
    this.buffers = Object.fromEntries(Object.entries(raw).map(([k, list]) => [k, list.map(toBuf)])) as Record<SoundName, AudioBuffer[]>;
    this.ctx = ctx;
    this.gain = gain;
    return ctx;
  }

  /** Play a sound now (or `delay` seconds from now). Returns false if it was not played. */
  play(name: SoundName, opts: { delay?: number; gain?: number } = {}): boolean {
    if (!this.enabled) return false;
    if (this.micLive && DURING_RECEIVE.has(name)) return false;
    const ctx = this.ensure();
    if (!ctx || !this.buffers || !this.gain) return false;
    if (ctx.state === 'suspended') void ctx.resume();
    const list = this.buffers[name];
    const src = ctx.createBufferSource();
    src.buffer = list[this.counter++ % list.length];
    let out: AudioNode = this.gain;
    if (opts.gain !== undefined) {
      const g = ctx.createGain();
      g.gain.value = opts.gain;
      g.connect(this.gain);
      out = g;
    }
    src.connect(out);
    src.start(ctx.currentTime + (opts.delay ?? 0));
    return true;
  }

  /** Number of sounds started so far (for tests and the debug view). */
  get played(): number {
    return this.counter;
  }

  get state(): AudioContextState | 'none' {
    return this.ctx?.state ?? 'none';
  }

  close(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.buffers = null;
    this.gain = null;
  }
}
