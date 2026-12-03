// LB-3 opt-in eval of the physical repairer (packages/medium/src/physical.ts) against the
// published rule repairer (the second, baseline-first candidate), on BOTH fixed sets (seed 2026 and held-out seed 7). Same cases, same
// denominators, same answer format as tools/eval/repair.ts. No model and no network.
// Usage: pnpm eval:repair:physical    (or: node tools/eval/repair-physical.ts)
// Writes build/repair-physical.json (ignored by git). It never touches lab/*.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baselineRepair, physicalRepair } from '../../packages/medium/src/index.ts';
import { cer } from '../../packages/modem/src/index.ts';
import { buildRepairSet, type RepairCase } from './repair-set.ts';

const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();

export interface KindRow {
  cases: number;
  rule: number;
  candidate: number;
  newlyCorrect: number;
  regressions: number;
}
export interface SetResult {
  name: string;
  seed: number;
  cases: number;
  rule: { exact: number; cer: number };
  candidate: { exact: number; cer: number };
  cerBefore: number;
  newlyCorrect: Array<{ kind: string; clean: string; rule: string; candidate: string }>;
  regressions: Array<{ kind: string; clean: string; rule: string; candidate: string }>;
  byKind: Record<string, KindRow>;
}

export function comparePhysical(seed: number, cases: RepairCase[] = buildRepairSet(seed)): SetResult {
  const byKind: Record<string, KindRow> = {};
  const newlyCorrect: SetResult['newlyCorrect'] = [];
  const regressions: SetResult['regressions'] = [];
  let ruleExact = 0, candExact = 0, eb = 0, er = 0, ec = 0, n = 0;
  for (const c of cases) {
    // The candidate gets only the received characters (code, page, confidence); the rules get the text.
    const rule = clean(baselineRepair(c.garbled));
    const cand = clean(physicalRepair(c.chars!).text);
    const ruleOk = rule === c.clean;
    const candOk = cand === c.clean;
    const row = (byKind[c.kind] ??= { cases: 0, rule: 0, candidate: 0, newlyCorrect: 0, regressions: 0 });
    row.cases++;
    if (ruleOk) { ruleExact++; row.rule++; }
    if (candOk) { candExact++; row.candidate++; }
    if (candOk && !ruleOk) { row.newlyCorrect++; newlyCorrect.push({ kind: c.kind, clean: c.clean, rule, candidate: cand }); }
    if (ruleOk && !candOk) { row.regressions++; regressions.push({ kind: c.kind, clean: c.clean, rule, candidate: cand }); }
    eb += cer(c.clean, clean(c.garbled)).errors;
    er += cer(c.clean, rule).errors;
    ec += cer(c.clean, cand).errors;
    n += c.clean.length;
  }
  return {
    name: seed === 2026 ? 'seed 2026 (the set the rules were tuned on)' : `seed ${seed} (held-out corruptions)`,
    seed,
    cases: cases.length,
    rule: { exact: ruleExact, cer: er / n },
    candidate: { exact: candExact, cer: ec / n },
    cerBefore: eb / n,
    newlyCorrect,
    regressions,
    byKind,
  };
}

const pct = (x: number) => (x * 100).toFixed(2) + '%';

export function report(results: SetResult[]): string {
  const lines: string[] = [];
  for (const r of results) {
    lines.push(`${r.name}: ${r.cases} cases`);
    lines.push(`  rule      ${r.rule.exact}/${r.cases} exact, CER ${pct(r.cerBefore)} -> ${pct(r.rule.cer)}`);
    lines.push(`  candidate ${r.candidate.exact}/${r.cases} exact, CER ${pct(r.cerBefore)} -> ${pct(r.candidate.cer)}`);
    lines.push(`  newly correct ${r.newlyCorrect.length}, regressions vs rule ${r.regressions.length}`);
    for (const [k, v] of Object.entries(r.byKind)) {
      lines.push(`  ${k.padEnd(18)} rule ${v.rule}/${v.cases}  candidate ${v.candidate}/${v.cases}  newly correct ${v.newlyCorrect}  regressions ${v.regressions}`);
    }
    for (const x of r.regressions) lines.push(`  REGRESSION [${x.kind}] ${x.clean} | rule: ${x.rule} | candidate: ${x.candidate}`);
  }
  return lines.join('\n');
}

/**
 * The first (replace-the-word-fixer) candidate's Windows report, copied by hand to this ignored
 * file before the rerun. Its numbers are shown beside the current candidate; nothing is recomputed.
 */
const FIRST = 'repair-physical.windows-run1.json';

export function firstCandidateLines(results: SetResult[], dir: string): string[] {
  if (!existsSync(dir + FIRST)) return [`(no preserved first-candidate report at build/${FIRST})`];
  const first = JSON.parse(readFileSync(dir + FIRST, 'utf8')).results as SetResult[];
  const lines: string[] = [];
  for (const r of results) {
    const f = first.find((x) => x.seed === r.seed);
    if (!f) continue;
    lines.push(`seed ${r.seed}: first candidate ${f.candidate.exact}/${f.cases} (new ${f.newlyCorrect.length}, regressions ${f.regressions.length}, CER ${pct(f.candidate.cer)}) -> baseline-first ${r.candidate.exact}/${r.cases} (new ${r.newlyCorrect.length}, regressions ${r.regressions.length}, CER ${pct(r.candidate.cer)})`);
    const have = new Set(r.newlyCorrect.map((x) => x.clean + '|' + x.candidate));
    const lost = f.newlyCorrect.filter((x) => !have.has(x.clean + '|' + x.candidate));
    for (const x of lost) lines.push(`  first-candidate win lost: [${x.kind}] ${x.clean} | baseline gives: ${clean(x.rule)}`);
    const now = new Set(r.regressions.map((x) => x.clean + '|' + x.kind));
    for (const x of f.regressions) if (!now.has(x.clean + '|' + x.kind)) lines.push(`  first-candidate regression fixed: [${x.kind}] ${x.clean}`);
  }
  return lines;
}

function main() {
  const results = [comparePhysical(2026), comparePhysical(7)];
  const out = { generatedAt: new Date().toISOString(), note: 'Opt-in candidate. Not published; lab/*.json unchanged.', results };
  const dir = fileURLToPath(new URL('../../build/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'repair-physical.json', JSON.stringify(out, null, 2) + '\n');
  console.log(report(results));
  console.log(firstCandidateLines(results, dir).join('\n'));
  console.log('Wrote build/repair-physical.json (cases that became correct are listed there).');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
