// Plays the diagram's text as real TTY tones (site-flow SF-4.3): the modem's encoder renders the
// codes at the audio context's sample rate; no recorded files. The context is created on the first
// play, which is always a visitor's click or a story event after "Sound on" (SF-2).
import { encodeCodes } from '@ghostline/modem';

export class TonePlayer {
  private ctx: AudioContext | null = null;
  private src: AudioBufferSourceNode | null = null;

  /** Start the tones; `now()` is seconds since they started on the audio clock (negative before). */
  async play(codes: number[]): Promise<{ now(): number }> {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new Error('This browser cannot play audio (no Web Audio).');
    const ctx = this.ctx ?? (this.ctx = new Ctor());
    if (ctx.state === 'suspended') await ctx.resume();
    const samples = encodeCodes(codes, { sampleRate: ctx.sampleRate });
    const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    this.stop();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = 0.7;
    src.connect(gain).connect(ctx.destination);
    const t0 = ctx.currentTime + 0.06;
    src.start(t0);
    this.src = src;
    // The audio clock advances in render quanta and can start late on a new context, so the
    // highlights run on performance.now(), anchored to when the tones start on that clock.
    const perfStart = performance.now() + (t0 - ctx.currentTime) * 1000 + (ctx.outputLatency || 0) * 1000;
    return { now: () => (performance.now() - perfStart) / 1000 };
  }

  /** Create and resume the audio context now (call inside a click), so later plays may start. */
  unlock(): void {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = this.ctx ?? (this.ctx = new Ctor());
    if (ctx.state === 'suspended') void ctx.resume();
  }

  stop(): void {
    try {
      this.src?.stop();
    } catch {
      /* not started yet */
    }
    this.src = null;
  }

  close(): void {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
