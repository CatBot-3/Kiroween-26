// CER vs SNR sweep through the phone-channel simulator (modem-core MC-3).
// Usage: pnpm eval:cer [--quick] [--update-baseline]
// Writes lab/cer.json. Exits 1 if CER at 15 dB for any condition is more than
// 0.5 percentage points above lab/cer-baseline.json.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { simulateChannel, type ChannelConfig } from '../../packages/channel/src/index.ts';
import {
  DEFAULT_STOP_BITS,
  cer,
  decodeSamples,
  encodeText,
  eventsToText,
  normalizeForTty,
  type EncodeOptions,
} from '../../packages/modem/src/index.ts';

const FS = 8000;
export const REFERENCE =
  'HELLO THIS IS A TTY CALL FROM THE LIBRARY ABOUT YOUR BOOK. IT IS DUE ON 12/04 AT 5:30 PM. ' +
  'PLEASE CALL 555-0142 OR COME BY. Q: CAN YOU RENEW IT? GA\n' +
  'YES THANKS. MY CARD IS #88213, ROOM 7 (WEST). THE FEE IS $2.50; OK? GA\n' +
  "THAT'S FINE! SEE YOU \"TOMORROW\" & BYE. GA OR SK";

interface Condition {
  id: string;
  label: string;
  encode: Partial<EncodeOptions>;
  channel: ChannelConfig;
}

export const CONDITIONS: Condition[] = [
  { id: 'phone', label: 'Phone line (300-3400 Hz, G.711)', encode: {}, channel: {} },
  {
    id: 'offset-plus',
    label: '+1% tones, 22.4 ms bits',
    encode: { markHz: 1414, spaceHz: 1818, bitMs: 22.4 },
    channel: {},
  },
  {
    id: 'offset-minus',
    label: '-1% tones, 21.6 ms bits',
    encode: { markHz: 1386, spaceHz: 1782, bitMs: 21.6 },
    channel: {},
  },
  { id: 'dropouts', label: '1% lost 20 ms frames', encode: {}, channel: { dropout: 0.01 } },
  { id: 'speech', label: 'Speech-like overlay at -10 dB', encode: {}, channel: { speechDb: -10 } },
];

export interface EvalPoint {
  snrDb: number;
  cer: number;
  errors: number;
  chars: number;
}
export interface EvalResult {
  generatedAt: string;
  gitRev: string;
  stopBits: number;
  sampleRate: number;
  seeds: number;
  reference: string;
  conditions: Array<{ id: string; label: string; points: EvalPoint[] }>;
}

export function runEval(opts: { quick?: boolean } = {}): EvalResult {
  // -12 to 30 dB: the low end shows where decoding fails (MC-3.2 amendment).
  const snrs = opts.quick ? [0, 15, 30] : Array.from({ length: 15 }, (_, i) => -12 + i * 3);
  const seeds = opts.quick ? 1 : 10;
  const ref = normalizeForTty(REFERENCE).text;
  const conditions = CONDITIONS.map((c) => {
    const clean = encodeText(REFERENCE, { sampleRate: FS, ...c.encode });
    const points = snrs.map((snrDb) => {
      let errors = 0;
      let chars = 0;
      for (let s = 0; s < seeds; s++) {
        const seed = 1000 * snrDb + 17 * s + c.id.length;
        const rx = simulateChannel(clean, FS, { ...c.channel, snrDb }, seed);
        const hyp = eventsToText(decodeSamples(rx, { sampleRate: FS }));
        const r = cer(ref, hyp);
        errors += r.errors;
        chars += r.length;
      }
      return { snrDb, cer: errors / chars, errors, chars };
    });
    return { id: c.id, label: c.label, points };
  });
  let gitRev = 'unknown';
  try {
    gitRev = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    /* not a git checkout */
  }
  return {
    generatedAt: new Date().toISOString(),
    gitRev,
    stopBits: DEFAULT_STOP_BITS,
    sampleRate: FS,
    seeds,
    reference: ref,
    conditions,
  };
}

/** Conditions whose CER at 15 dB exceeds the baseline by more than `tolerance`. */
export function regressions(result: EvalResult, baseline: EvalResult, tolerance = 0.005): string[] {
  const out: string[] = [];
  for (const c of result.conditions) {
    const now = c.points.find((p) => p.snrDb === 15);
    const base = baseline.conditions.find((b) => b.id === c.id)?.points.find((p) => p.snrDb === 15);
    if (now && base && now.cer > base.cer + tolerance) {
      out.push(`${c.id}: CER at 15 dB ${(now.cer * 100).toFixed(2)}% > baseline ${(base.cer * 100).toFixed(2)}% + 0.5 pp`);
    }
  }
  return out;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const quick = args.has('--quick');
  const labDir = fileURLToPath(new URL('../../lab/', import.meta.url));
  mkdirSync(labDir, { recursive: true });
  const t = performance.now();
  const result = runEval({ quick });
  const secs = ((performance.now() - t) / 1000).toFixed(1);

  for (const c of result.conditions) {
    const row = c.points.map((p) => `${p.snrDb}dB:${(p.cer * 100).toFixed(1)}%`).join(' ');
    console.log(`${c.id.padEnd(13)} ${row}`);
  }
  console.log(`(${secs} s, ${result.seeds} seed(s) per point)`);

  if (!quick) writeFileSync(labDir + 'cer.json', JSON.stringify(result, null, 2) + '\n');
  const basePath = labDir + 'cer-baseline.json';
  if (args.has('--update-baseline')) {
    if (quick) throw new Error('--update-baseline needs a full run (no --quick)');
    writeFileSync(basePath, JSON.stringify(result, null, 2) + '\n');
    console.log('baseline updated: lab/cer-baseline.json');
    return;
  }
  if (existsSync(basePath)) {
    const bad = regressions(result, JSON.parse(readFileSync(basePath, 'utf8')) as EvalResult);
    if (bad.length) {
      for (const b of bad) console.error('REGRESSION ' + b);
      process.exit(1);
    }
    console.log('no regression at 15 dB vs lab/cer-baseline.json');
  } else {
    console.log('no baseline yet; run with --update-baseline to create lab/cer-baseline.json');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
