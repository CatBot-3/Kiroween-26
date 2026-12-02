// Fixtures rendered by GhostLine's own encoder (modem-core task 13.2).
// Names say where they come from: *_ghostline_* is our encoder; *_ghostline-phone20db_*
// is our encoder through the phone-channel simulator at 20 dB SNR (seed 42).
// These are round-trip fixtures; the independent oracle is minimodem (make.sh).
// Usage: pnpm fixtures:ghostline
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mulberry32, simulateChannel, speechLike, gaussian } from '../../packages/channel/src/index.ts';
import { encodeText, encodeWav, normalizeForTty } from '../../packages/modem/src/index.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = root + 'fixtures/';
mkdirSync(out, { recursive: true });

const lines = readFileSync(root + 'tools/fixtures/texts.txt', 'utf8')
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const i = l.indexOf('|');
    return { name: l.slice(0, i), text: l.slice(i + 1).replace(/\\n/g, '\n') };
  });

function pad(x: Float32Array, fs: number, before: number, after: number): Float32Array {
  const y = new Float32Array(Math.round((before + after) * fs) + x.length);
  y.set(x, Math.round(before * fs));
  return y;
}

function write(name: string, samples: Float32Array, fs: number, text: string) {
  writeFileSync(out + name + '.wav', encodeWav(samples, fs));
  writeFileSync(out + name + '.txt', text);
  console.log(`${name}.wav  ${(samples.length / fs).toFixed(1)} s`);
}

for (const { name, text } of lines) {
  const expected = normalizeForTty(text).text;
  const fs = 8000;
  write(`${name}_ghostline_8k`, pad(encodeText(text, { sampleRate: fs }), fs, 0.5, 0.5), fs, expected);
  if (name === 'hello-ga' || name === 'figures') {
    write(`${name}_ghostline_48k`, pad(encodeText(text, { sampleRate: 48000 }), 48000, 0.5, 0.5), 48000, expected);
  }
  if (name === 'voicemail') {
    const clean = pad(encodeText(text, { sampleRate: fs }), fs, 1.5, 1);
    write(`${name}_ghostline-phone20db_8k`, simulateChannel(clean, fs, { snrDb: 20 }, 42), fs, expected);
  }
}

// A recording with no TTY tones: speech-like signal plus a little noise (recording-decoder RD-3).
{
  const fs = 8000;
  const rng = mulberry32(99);
  const s = speechLike(6, fs, rng);
  for (let i = 0; i < s.length; i++) s[i] = 0.6 * s[i] + 0.005 * gaussian(rng);
  write('no-tty_speechlike_8k', s, fs, '');
}
