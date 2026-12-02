/**
 * Seeded, deterministic phone-channel simulator (modem-core design, MC-3).
 * Every stage takes a Float32Array and returns a new one; randomness comes only
 * from the Rng passed in, so the same seed always gives the same samples.
 */
import { bandpass } from '@ghostline/modem';

export type Rng = () => number;

/** mulberry32: small, fast, seedable PRNG returning [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box-Muller). */
export function gaussian(rng: Rng): number {
  let u = rng();
  if (u < 1e-12) u = 1e-12;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Telephone band 300-3400 Hz (2nd-order high-pass and low-pass, each applied twice). */
export function bandLimit(x: Float32Array, fs: number, lowHz = 300, highHz = 3400): Float32Array {
  const f = bandpass(fs, lowHz, highHz, 2);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = f.process(x[i]);
  return out;
}

const MU_BIAS = 0x84;
const MU_CLIP = 32635;

/** ITU-T G.711 mu-law: 16-bit linear sample -> 8-bit code. */
export function muLawEncodeSample(pcm16: number): number {
  let s = Math.max(-32768, Math.min(32767, Math.round(pcm16)));
  const sign = s < 0 ? 0x80 : 0;
  if (s < 0) s = -s;
  if (s > MU_CLIP) s = MU_CLIP;
  s += MU_BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) exponent--;
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

/** ITU-T G.711 mu-law: 8-bit code -> 16-bit linear sample. */
export function muLawDecodeSample(code: number): number {
  const u = ~code & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  const mag = (((mantissa << 3) + MU_BIAS) << exponent) - MU_BIAS;
  return sign ? 0 - mag : mag; // 0 - 0 is +0, avoiding -0
}

export function muLawEncode(x: Float32Array): Uint8Array {
  const out = new Uint8Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = muLawEncodeSample(x[i] * 32768);
  return out;
}

export function muLawDecode(codes: Uint8Array): Float32Array {
  const out = new Float32Array(codes.length);
  for (let i = 0; i < codes.length; i++) out[i] = muLawDecodeSample(codes[i]) / 32768;
  return out;
}

/** Mu-law encode then decode: the quantization a G.711 call applies. */
export function muLaw(x: Float32Array): Float32Array {
  return muLawDecode(muLawEncode(x));
}

/** Mean power over the 10 ms frames whose energy is at least 1% of the loudest frame. */
export function activePower(x: Float32Array, fs: number): number {
  const frame = Math.max(1, Math.round(fs / 100));
  const energies: number[] = [];
  for (let i = 0; i < x.length; i += frame) {
    let e = 0;
    const end = Math.min(x.length, i + frame);
    for (let j = i; j < end; j++) e += x[j] * x[j];
    energies.push(e / (end - i));
  }
  const max = Math.max(0, ...energies);
  if (max === 0) return 0;
  let sum = 0;
  let n = 0;
  for (const e of energies) if (e >= max * 0.01) {
    sum += e;
    n++;
  }
  return sum / n;
}

/** White Gaussian noise band-limited to 300-3400 Hz with the given power. */
export function bandNoise(length: number, fs: number, power: number, rng: Rng): Float32Array {
  const w = new Float32Array(length);
  for (let i = 0; i < length; i++) w[i] = gaussian(rng);
  const b = bandLimit(w, fs);
  let p = 0;
  for (let i = 0; i < length; i++) p += b[i] * b[i];
  p /= Math.max(1, length);
  const g = p > 0 ? Math.sqrt(power / p) : 0;
  for (let i = 0; i < length; i++) b[i] *= g;
  return b;
}

/** Add band-limited white noise so the in-band SNR over the active signal is `snrDb`. */
export function addNoise(x: Float32Array, fs: number, snrDb: number, rng: Rng, reference?: Float32Array): Float32Array {
  const ps = activePower(bandLimit(reference ?? x, fs), fs);
  const n = bandNoise(x.length, fs, ps / Math.pow(10, snrDb / 10), rng);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] + n[i];
  return out;
}

/** Zero each 20 ms frame with probability p (lost packets). */
export function dropouts(x: Float32Array, fs: number, p: number, rng: Rng, frameMs = 20): Float32Array {
  const out = Float32Array.from(x);
  const frame = Math.round((frameMs * fs) / 1000);
  for (let i = 0; i < out.length; i += frame) if (rng() < p) out.fill(0, i, Math.min(out.length, i + frame));
  return out;
}

/** Two-pole resonator (constant peak gain), used for formants. */
class Resonator {
  private y1 = 0;
  private y2 = 0;
  private a1 = 0;
  private a2 = 0;
  private g = 0;
  set(fs: number, f: number, bw: number) {
    const r = Math.exp((-Math.PI * bw) / fs);
    this.a1 = -2 * r * Math.cos((2 * Math.PI * f) / fs);
    this.a2 = r * r;
    this.g = 1 - r;
  }
  process(x: number) {
    const y = this.g * x - this.a1 * this.y1 - this.a2 * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/**
 * Synthetic speech-like signal: a glottal pulse train with gliding pitch
 * (100-220 Hz) through three formant resonators whose frequencies change per
 * syllable, with a 4 Hz syllable envelope and short pauses. Peak about 0.5.
 * Synthetic so no speech clip has to be licensed.
 */
export function speechLike(seconds: number, fs: number, rng: Rng): Float32Array {
  const n = Math.round(seconds * fs);
  const out = new Float32Array(n);
  const f = [new Resonator(), new Resonator(), new Resonator()];
  let phase = 0;
  let syl = 0;
  let sylLen = 0;
  let f0a = 120;
  let f0b = 160;
  let voiced = true;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    if (syl >= sylLen) {
      syl = 0;
      sylLen = Math.round((0.15 + 0.2 * rng()) * fs);
      voiced = rng() > 0.15;
      f0a = 100 + 120 * rng();
      f0b = 100 + 120 * rng();
      f[0].set(fs, 300 + 600 * rng(), 80);
      f[1].set(fs, 900 + 1600 * rng(), 120);
      f[2].set(fs, 2300 + 900 * rng(), 160);
    }
    const u = syl / sylLen;
    const f0 = f0a + (f0b - f0a) * u;
    const env = voiced ? Math.sin(Math.PI * u) ** 2 : 0;
    phase += f0 / fs;
    let src = 0;
    if (phase >= 1) {
      phase -= 1;
      src = 1;
    }
    src += 0.02 * gaussian(rng); // breath noise
    const s = env * (f[0].process(src) + 0.7 * f[1].process(src) + 0.4 * f[2].process(src));
    out[i] = s;
    if (Math.abs(s) > peak) peak = Math.abs(s);
    syl++;
  }
  const g = peak > 0 ? 0.5 / peak : 0;
  for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}

/** Short room reverb: direct path plus exponentially decaying noise tail (50 ms). */
export function reverb(x: Float32Array, fs: number, rt60 = 0.3, rng: Rng, wet = 0.3): Float32Array {
  const len = Math.round(0.05 * fs);
  const ir = new Float32Array(len);
  const decay = Math.log(1000) / (rt60 * fs);
  let e = 0;
  for (let i = 1; i < len; i++) {
    ir[i] = gaussian(rng) * Math.exp(-decay * i);
    e += ir[i] * ir[i];
  }
  const g = e > 0 ? wet / Math.sqrt(e) : 0;
  for (let i = 1; i < len; i++) ir[i] *= g;
  ir[0] = 1;
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    if (xi === 0) continue;
    const end = Math.min(len, x.length - i);
    for (let k = 0; k < end; k++) out[i + k] += xi * ir[k];
  }
  return out;
}

export interface ChannelConfig {
  /** In-band SNR in dB; omit for no noise. */
  snrDb?: number;
  /** Apply the 300-3400 Hz telephone band. Default true. */
  band?: boolean;
  /** G.711 mu-law quantization. Default true. */
  muLaw?: boolean;
  /** Probability of losing each 20 ms frame. */
  dropout?: number;
  /** Speech-like overlay level relative to the signal's active power, in dB (e.g. -10). */
  speechDb?: number;
  /** Room reverb RT60 in seconds. */
  reverbRt60?: number;
}

/**
 * Apply the configured stages in a fixed order: reverb, speech overlay, noise,
 * band limit, dropouts, mu-law. Input must already be at the channel rate (8 kHz
 * for a phone line). Deterministic for a given seed.
 */
export function simulateChannel(x: Float32Array, fs: number, cfg: ChannelConfig, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const clean = x;
  let y = x;
  if (cfg.reverbRt60 && cfg.reverbRt60 > 0) y = reverb(y, fs, cfg.reverbRt60, rng);
  if (cfg.speechDb !== undefined) {
    const sp = speechLike(y.length / fs, fs, rng);
    const g = Math.sqrt((activePower(clean, fs) * Math.pow(10, cfg.speechDb / 10)) / Math.max(1e-12, activePower(sp, fs)));
    const mixed = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) mixed[i] = y[i] + g * (sp[i] ?? 0);
    y = mixed;
  }
  if (cfg.snrDb !== undefined) y = addNoise(y, fs, cfg.snrDb, rng, clean);
  if (cfg.band ?? true) y = bandLimit(y, fs);
  if (cfg.dropout && cfg.dropout > 0) y = dropouts(y, fs, cfg.dropout, rng);
  if (cfg.muLaw ?? true) y = muLaw(y);
  return y;
}
