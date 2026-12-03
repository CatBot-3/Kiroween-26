// LB-3 opt-in comparison: the 47/41 reference (default physicalRepair) against the same repairer
// with the contextual ranker (packages/medium/src/context.ts), on the two fixed sets (seeds 2026
// and 7) and the locked fresh set (repair-fresh-set.ts). No model, no network.
// Usage: pnpm eval:repair:ranker    (or: node tools/eval/repair-ranker.ts)
// Writes build/repair-ranker.json (ignored by git). It never touches lab/*.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baselineRepair, contextRanker, physicalRepair, WORDS, type PhysicalOptions, type RxChar } from '../../packages/medium/src/index.ts';
import { cer } from '../../packages/modem/src/index.ts';
import { buildRepairSet } from './repair-set.ts';
import { buildFreshSet } from './repair-fresh-set.ts';

const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();

export interface EvalCase {
  clean: string;
  garbled: string;
  kind: string;
  chars: RxChar[];
}
export interface Change {
  kind: string;
  clean: string;
  reference: string;
  ranked: string;
}
export interface ArmResult {
  name: string;
  cases: number;
  rule: number;
  reference: number;
  ranked: number;
  cerBefore: number;
  cerReference: number;
  cerRanked: number;
  newlyCorrect: Change[];
  regressions: Change[];
  /** Cases whose output changed but stayed wrong, so they show the ranker never made one worse by changing it. */
  changedStillWrong: Change[];
  byKind: Record<string, { cases: number; reference: number; ranked: number; newlyCorrect: number; regressions: number }>;
  /** Cases whose sentence uses only words in the built-in list (the vocabulary the repairers know). */
  knownVocab?: { cases: number; reference: number; ranked: number };
}

const allKnown = (s: string) => s.split(' ').every((w) => WORDS.has(w) || !/^[A-Z]+$/.test(w) || (w.length > 3 && w.endsWith('S') && WORDS.has(w.slice(0, -1))));

/** Which repairer options each arm uses. Default: reference = none, ranked = the contextual ranker. */
export interface Arms {
  reference?: PhysicalOptions;
  ranked?: PhysicalOptions;
}

export function compareRanker(name: string, cases: EvalCase[], arms: Arms = {}): ArmResult {
  const refOpts = arms.reference ?? {};
  const ranker = arms.ranked ?? contextRanker();
  const byKind: ArmResult['byKind'] = {};
  const r: ArmResult = {
    name, cases: cases.length, rule: 0, reference: 0, ranked: 0, cerBefore: 0, cerReference: 0, cerRanked: 0,
    newlyCorrect: [], regressions: [], changedStillWrong: [], byKind,
  };
  const kv = { cases: 0, reference: 0, ranked: 0 };
  let n = 0, eb = 0, er = 0, ek = 0;
  for (const c of cases) {
    const rule = clean(baselineRepair(c.garbled));
    const ref = clean(physicalRepair(c.chars, refOpts).text);
    const ranked = clean(physicalRepair(c.chars, ranker).text);
    const row = (byKind[c.kind] ??= { cases: 0, reference: 0, ranked: 0, newlyCorrect: 0, regressions: 0 });
    row.cases++;
    if (rule === c.clean) r.rule++;
    const refOk = ref === c.clean;
    const rankOk = ranked === c.clean;
    if (refOk) { r.reference++; row.reference++; }
    if (rankOk) { r.ranked++; row.ranked++; }
    const ch: Change = { kind: c.kind, clean: c.clean, reference: ref, ranked };
    if (rankOk && !refOk) { r.newlyCorrect.push(ch); row.newlyCorrect++; }
    if (refOk && !rankOk) { r.regressions.push(ch); row.regressions++; }
    if (!rankOk && !refOk && ranked !== ref) r.changedStillWrong.push(ch);
    if (allKnown(c.clean)) { kv.cases++; if (refOk) kv.reference++; if (rankOk) kv.ranked++; }
    eb += cer(c.clean, clean(c.garbled)).errors;
    er += cer(c.clean, ref).errors;
    ek += cer(c.clean, ranked).errors;
    n += c.clean.length;
  }
  r.cerBefore = eb / n; r.cerReference = er / n; r.cerRanked = ek / n;
  if (kv.cases && kv.cases !== cases.length) r.knownVocab = kv;
  return r;
}

export const sets = (): Array<{ name: string; cases: EvalCase[] }> => [
  { name: 'seed 2026 (fixed corpus)', cases: buildRepairSet(2026).map((c) => ({ ...c, chars: c.chars! })) },
  { name: 'seed 7 (fixed corpus)', cases: buildRepairSet(7).map((c) => ({ ...c, chars: c.chars! })) },
  { name: 'fresh (locked, seed 4242)', cases: buildFreshSet() },
];

const pct = (x: number) => (x * 100).toFixed(2) + '%';

export function report(results: ArmResult[], labels = { reference: 'reference', ranked: 'ranked' }): string {
  const R = labels.reference, K = labels.ranked;
  const L: string[] = [];
  for (const r of results) {
    L.push(`${r.name}: ${r.cases} cases`);
    L.push(`  rules ${r.rule}/${r.cases}   ${R} ${r.reference}/${r.cases} CER ${pct(r.cerBefore)} -> ${pct(r.cerReference)}   ${K} ${r.ranked}/${r.cases} CER ${pct(r.cerRanked)}`);
    L.push(`  ${K} vs ${R}: newly correct ${r.newlyCorrect.length}, regressions ${r.regressions.length}, net ${r.newlyCorrect.length - r.regressions.length}`);
    for (const [k, v] of Object.entries(r.byKind)) L.push(`  ${k.padEnd(18)} ${R} ${v.reference}/${v.cases}  ${K} ${v.ranked}/${v.cases}  new ${v.newlyCorrect}  regressions ${v.regressions}`);
    if (r.knownVocab) L.push(`  sentences with only known words: ${R} ${r.knownVocab.reference}/${r.knownVocab.cases}  ${K} ${r.knownVocab.ranked}/${r.knownVocab.cases}`);
    for (const x of r.newlyCorrect) L.push(`  NEW        [${x.kind}] ${x.clean} | ${R}: ${x.reference}`);
    for (const x of r.regressions) L.push(`  REGRESSION [${x.kind}] ${x.clean} | ${R}: ${x.reference} | ${K}: ${x.ranked}`);
    for (const x of r.changedStillWrong) L.push(`  changed, still wrong [${x.kind}] ${x.clean} | ${R}: ${x.reference} | ${K}: ${x.ranked}`);
  }
  return L.join('\n');
}

function main() {
  const results = sets().map((s) => compareRanker(s.name, s.cases));
  const dir = fileURLToPath(new URL('../../build/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'repair-ranker.json', JSON.stringify({ generatedAt: new Date().toISOString(), note: 'Opt-in experiment. lab/*.json unchanged.', results }, null, 2) + '\n');
  console.log(report(results));
  console.log('Wrote build/repair-ranker.json');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
