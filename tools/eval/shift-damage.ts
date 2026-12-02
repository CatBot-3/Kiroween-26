// Diagnostic: what each kind of shift damage looks like through our decoder.
// Usage: node tools/eval/shift-damage.ts
import { FIGS, LTRS, decodeSamples, encodeCodes, eventsToText, textToCodes } from '../../packages/modem/src/index.ts';

const show = (label: string, codes: number[]) =>
  console.log(label.padEnd(34), JSON.stringify(eventsToText(decodeSamples(encodeCodes(codes, { sampleRate: 8000 }), { sampleRate: 8000 }))));
const dropNth = (codes: number[], n: number) => {
  const idx = codes.map((c, i) => (c === LTRS || c === FIGS ? i : -1)).filter((i) => i >= 0);
  return codes.filter((_, i) => i !== idx[n]);
};

for (const t of ['AT 3 PM TODAY', 'CALL 555-1234', 'APT 4B NOW', 'CAN I MOVE MY 3 PM VISIT TO 4 PM GA']) {
  const c = textToCodes(t);
  const n = c.filter((x) => x === LTRS || x === FIGS).length;
  for (let k = 1; k < n; k++) show(`${t} drop shift ${k}`, dropNth(c, k));
}
show('12 34 56 OK (sender no unshift)', textToCodes('12 34 56 OK', { unshiftOnSpace: false }));
show('555 0142 (sender no unshift)', textToCodes('CALL 555 0142', { unshiftOnSpace: false }));
