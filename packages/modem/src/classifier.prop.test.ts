import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
// Test-only import of the simulator's signal generators (no runtime dependency).
import { bandLimit, gaussian, mulberry32, speechLike } from '../../channel/src/index.ts';
import { TtyDecoder, decodeSamples, encodeCodes, type TtyEvent } from './index.ts';

const chars = (ev: TtyEvent[]) => ev.filter((e) => e.kind === 'char' || e.kind === 'shift');

function noise(seconds: number, fs: number, rms: number, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const x = new Float32Array(Math.round(seconds * fs));
  for (let i = 0; i < x.length; i++) x[i] = rms * gaussian(rng);
  return x;
}

function decodeStreaming(x: Float32Array, fs: number): TtyEvent[] {
  const dec = new TtyDecoder({ sampleRate: fs });
  const out: TtyEvent[] = [];
  for (let i = 0; i < x.length; i += 128) out.push(...dec.push(x.subarray(i, i + 128)));
  out.push(...dec.flush());
  return out;
}

describe('MC-4 no characters from non-TTY audio', () => {
  it('60 s of digital silence: no events at all except signal', () => {
    const ev = decodeStreaming(new Float32Array(60 * 8000), 8000);
    expect(ev.filter((e) => e.kind !== 'signal')).toEqual([]);
    expect(ev.filter((e) => e.kind === 'signal').every((e) => e.kind === 'signal' && e.state === 'silence')).toBe(true);
  });

  for (const fs of [8000, 48000]) {
    it(`60 s of white noise at ${fs} Hz: at most 1 character`, () => {
      const ev = decodeStreaming(noise(60, fs, 0.1, 11), fs);
      expect(chars(ev).length).toBeLessThanOrEqual(1);
    });

    it(`60 s of speech-like signal at ${fs} Hz: at most 1 character`, () => {
      const ev = decodeStreaming(speechLike(60, fs, mulberry32(12)), fs);
      expect(chars(ev).length).toBeLessThanOrEqual(1);
    });
  }

  it('60 s of band-limited speech-like signal plus noise at 8 kHz: at most 1 character', () => {
    const fs = 8000;
    const s = speechLike(60, fs, mulberry32(13));
    const n = noise(60, fs, 0.01, 14);
    for (let i = 0; i < s.length; i++) s[i] += n[i];
    expect(chars(decodeStreaming(bandLimit(s, fs), fs)).length).toBeLessThanOrEqual(1);
  });

  it('P4: 10 s of silence, white noise or speech-like produce no characters (any seed)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        fc.constantFrom('silence', 'noise', 'speech'),
        fc.double({ min: -40, max: -6, noNaN: true }),
        (seed, kind, dbfs) => {
          const fs = 8000;
          const rms = Math.pow(10, dbfs / 20);
          let x: Float32Array;
          if (kind === 'silence') x = new Float32Array(10 * fs);
          else if (kind === 'noise') x = noise(10, fs, rms, seed);
          else {
            x = speechLike(10, fs, mulberry32(seed));
            for (let i = 0; i < x.length; i++) x[i] *= rms / 0.15;
          }
          expect(chars(decodeSamples(x, { sampleRate: fs }))).toEqual([]);
        },
      ),
      { numRuns: 30 },
    );
  });

  it('signal state reports tone during TTY audio and voice during speech', () => {
    const fs = 8000;
    const tty = encodeCodes([1, 2, 3, 4, 5, 6], { sampleRate: fs });
    const dec = new TtyDecoder({ sampleRate: fs });
    const states = dec.push(tty).filter((e) => e.kind === 'signal').map((e) => (e.kind === 'signal' ? e.state : ''));
    expect(states.filter((s) => s === 'tone').length).toBeGreaterThan(states.length * 0.8);
    const sp = new TtyDecoder({ sampleRate: fs })
      .push(speechLike(3, fs, mulberry32(5)))
      .filter((e) => e.kind === 'signal')
      .map((e) => (e.kind === 'signal' ? e.state : ''));
    expect(sp.filter((s) => s === 'voice').length).toBeGreaterThan(sp.filter((s) => s === 'tone').length * 3);
  });
});

describe('MC-11.3 framing errors', () => {
  it('P5: a frame whose stop bit is space never yields a character or shift', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 31 }), fc.constantFrom(8000, 48000), (code, fs) => {
        // Hand-built frame: start, 5 data bits, then the "stop" bit as space,
        // followed by 30 ms of space so no stop mark can be found, then silence.
        const bitN = Math.round(0.022 * fs);
        const bits = [0, ...[0, 1, 2, 3, 4].map((i) => (code >> i) & 1), 0];
        const lead = Math.round(0.03 * fs);
        const x = new Float32Array(lead + bits.length * bitN + Math.round(0.03 * fs) + fs / 2);
        let phase = 0;
        for (let i = 0; i < lead + bits.length * bitN + Math.round(0.03 * fs); i++) {
          const b = i < lead ? 1 : bits[Math.floor((i - lead) / bitN)] ?? 0;
          x[i] = 0.5 * Math.sin(phase);
          phase += (2 * Math.PI * (b ? 1400 : 1800)) / fs;
        }
        const ev = decodeSamples(x, { sampleRate: fs });
        expect(chars(ev)).toEqual([]);
        expect(ev.some((e) => e.kind === 'framing-error')).toBe(true);
      }),
      { numRuns: 32 },
    );
  });
});

describe('MC-11.7 unshift on space (decision 20)', () => {
  // FIGS 1 2 SPACE then code 3 with no shift code: a sender that unshifts on space (minimodem) means "A".
  const codes = [27, 23, 19, 4, 3];
  const decode = (unshiftOnSpace?: boolean) =>
    decodeSamples(encodeCodes(codes, { sampleRate: 8000 }), { sampleRate: 8000, unshiftOnSpace }).filter((e) => e.kind === 'char');

  it('a space received in FIGS returns the decoder to LTRS; the space keeps the page it was read on', () => {
    const ev = decode();
    expect(ev.map((e) => (e.kind === 'char' ? e.char : ''))).toEqual(['1', '2', ' ', 'A']);
    expect(ev.map((e) => (e.kind === 'char' ? e.shift : ''))).toEqual(['FIGS', 'FIGS', 'FIGS', 'LTRS']);
  });

  it('unshiftOnSpace: false keeps FIGS after a space', () => {
    expect(decode(false).map((e) => (e.kind === 'char' ? e.char : ''))).toEqual(['1', '2', ' ', '-']);
  });
});

describe('MC-7 streaming latency', () => {
  for (const fs of [8000, 44100, 48000]) {
    it(`every character is emitted within 50 ms of its first stop bit end at ${fs} Hz (128-sample pushes)`, () => {
      const codes = [31, 3, 25, 14, 9, 1, 27, 23, 19, 1, 31, 26, 3];
      const x = encodeCodes(codes, { sampleRate: fs, stopBits: 1 });
      const dec = new TtyDecoder({ sampleRate: fs });
      const lat: number[] = [];
      for (let i = 0; i < x.length; i += 128) {
        const ev = dec.push(x.subarray(i, i + 128));
        const now = Math.min(x.length, i + 128) / fs;
        for (const e of ev) if (e.kind === 'char' || e.kind === 'shift') lat.push(now - e.t1);
      }
      expect(lat.length).toBe(codes.length);
      for (const l of lat) expect(l).toBeLessThanOrEqual(0.05);
    });
  }

  it('char event times line up with the transmitted frames (t0 within 3 ms)', () => {
    const fs = 48000;
    const x = encodeCodes([3, 3, 3], { sampleRate: fs, stopBits: 1, fadeMs: 5 });
    const ev = decodeSamples(x, { sampleRate: fs }).filter((e) => e.kind === 'char');
    ev.forEach((e, i) => {
      if (e.kind !== 'char') return;
      expect(Math.abs(e.t0 - (0.005 + i * 0.154))).toBeLessThan(0.003);
      expect(e.confidence).toBeGreaterThan(0.9);
    });
  });
});
