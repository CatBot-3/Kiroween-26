/** WAV encode/decode on plain bytes. No Node or DOM APIs, so it works everywhere. */

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataLen = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataLen, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, dataLen, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return new Uint8Array(buf);
}

/** Decode PCM 8/16/24/32-bit or float32 WAV; channels are mixed to mono. */
export function decodeWav(bytes: Uint8Array): { sampleRate: number; samples: Float32Array } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') {
    throw new Error('Not a WAV file (missing RIFF/WAVE header)');
  }
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let off = 12;
  while (off + 8 <= bytes.byteLength) {
    const id = tag(off);
    const size = v.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > bytes.byteLength) throw new Error('Truncated WAV fmt chunk');
      let format = v.getUint16(body, true);
      const channels = v.getUint16(body + 2, true);
      const rate = v.getUint32(body + 4, true);
      const bits = v.getUint16(body + 14, true);
      if (format === 0xfffe && size >= 40) format = v.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
      fmt = { format, channels, rate, bits };
    } else if (id === 'data') {
      if (!fmt) throw new Error('WAV data chunk before fmt chunk');
      const { format, channels, rate, bits } = fmt;
      if (channels < 1) throw new Error('WAV has no channels');
      const bps = bits / 8;
      const avail = Math.min(size, bytes.byteLength - body);
      const frames = Math.floor(avail / (bps * channels));
      const out = new Float32Array(frames);
      const read = (o: number): number => {
        if (format === 3 && bits === 32) return v.getFloat32(o, true);
        if (format !== 1) throw new Error(`Unsupported WAV format ${format} (${bits}-bit)`);
        switch (bits) {
          case 8:
            return (v.getUint8(o) - 128) / 128;
          case 16:
            return v.getInt16(o, true) / 32768;
          case 24: {
            let x = v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);
            if (x & 0x800000) x -= 0x1000000;
            return x / 8388608;
          }
          case 32:
            return v.getInt32(o, true) / 2147483648;
          default:
            throw new Error(`Unsupported WAV bit depth ${bits}`);
        }
      };
      for (let i = 0; i < frames; i++) {
        let s = 0;
        for (let c = 0; c < channels; c++) s += read(body + (i * channels + c) * bps);
        out[i] = s / channels;
      }
      return { sampleRate: rate, samples: out };
    }
    off = body + size + (size & 1);
  }
  throw new Error('WAV file has no data chunk');
}
