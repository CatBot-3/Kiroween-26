// Diagnostic: dump decoder events in a time range for one condition/SNR/seed.
// Usage: node tools/eval/diag-events.ts <conditionId> <snrDb> <seed> <fromSec> <toSec>
import { simulateChannel } from '../../packages/channel/src/index.ts';
import { decodeSamples, encodeText } from '../../packages/modem/src/index.ts';
import { CONDITIONS, REFERENCE } from './cer.ts';

const [id, snr, seed, from, to] = process.argv.slice(2);
const c = CONDITIONS.find((x) => x.id === id)!;
const fs = 8000;
const clean = encodeText(REFERENCE, { sampleRate: fs, ...c.encode });
const rx = simulateChannel(clean, fs, { ...c.channel, snrDb: Number(snr) }, Number(seed));
const ref = decodeSamples(clean, { sampleRate: fs });
const ev = decodeSamples(rx, { sampleRate: fs });
const inRange = (t: number) => t >= Number(from) && t <= Number(to);
for (const [name, list] of [['clean', ref], ['noisy', ev]] as const) {
  console.log(`--- ${name}`);
  for (const e of list) {
    if (e.kind === 'signal') continue;
    if (!inRange(e.t0)) continue;
    if (e.kind === 'framing-error') console.log(e.t0.toFixed(4), 'FRAMING-ERROR');
    else console.log(e.t0.toFixed(4), e.kind, JSON.stringify(e.kind === 'char' ? e.char : e.shift), e.code, e.confidence.toFixed(2));
  }
}
