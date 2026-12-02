// Diagnostic: print decoded text vs reference for one condition and SNR.
// Usage: node tools/eval/diag.ts <conditionId> <snrDb|clean> [seed]
import { simulateChannel } from '../../packages/channel/src/index.ts';
import { cer, decodeSamples, encodeText, eventsToText, normalizeForTty } from '../../packages/modem/src/index.ts';
import { CONDITIONS, REFERENCE } from './cer.ts';

const [id = 'phone', snrArg = '15', seedArg = '1'] = process.argv.slice(2);
const c = CONDITIONS.find((x) => x.id === id);
if (!c) throw new Error(`unknown condition ${id}; one of ${CONDITIONS.map((x) => x.id).join(', ')}`);
const fs = 8000;
const clean = encodeText(REFERENCE, { sampleRate: fs, ...c.encode });
const cfg = snrArg === 'clean' ? c.channel : { ...c.channel, snrDb: Number(snrArg) };
const rx = simulateChannel(clean, fs, cfg, Number(seedArg));
const ev = decodeSamples(rx, { sampleRate: fs });
const hyp = eventsToText(ev);
const ref = normalizeForTty(REFERENCE).text;
console.log('REF:', JSON.stringify(ref));
console.log('HYP:', JSON.stringify(hyp));
console.log('CER:', cer(ref, hyp));
console.log('framing errors:', ev.filter((e) => e.kind === 'framing-error').length);
