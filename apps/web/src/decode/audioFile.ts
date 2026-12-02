/** Rate the browser resamples recordings to before decoding (recording-decoder design). */
export const DECODE_RATE = 16000;

export interface MonoAudio {
  sampleRate: number;
  samples: Float32Array;
}

export class AudioFormatError extends Error {}

/**
 * Decode any container the browser supports (WAV, MP3, M4A, WebM) to mono
 * samples at DECODE_RATE using an OfflineAudioContext. Runs entirely locally.
 */
export async function decodeAudioBytes(bytes: ArrayBuffer): Promise<MonoAudio> {
  const Ctx: typeof OfflineAudioContext | undefined =
    globalThis.OfflineAudioContext ?? (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctx) throw new AudioFormatError('This browser cannot decode audio files (no Web Audio).');
  const ctx = new Ctx(1, 1, DECODE_RATE);
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(bytes);
  } catch {
    throw new AudioFormatError('This file could not be read as audio.');
  }
  const n = buf.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += ch[i];
  }
  if (buf.numberOfChannels > 1) for (let i = 0; i < n; i++) mono[i] /= buf.numberOfChannels;
  return { sampleRate: buf.sampleRate, samples: mono };
}
