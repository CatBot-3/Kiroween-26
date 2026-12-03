// LB-3 opt-in experiment: evidence-gated LTRS -> FIGS (`strictShift`). Compares the opt-in
// contextual ranker (85/140 on the fresh set) with the same ranker plus `strictShift`, on the
// three existing corpora (seed 2026, seed 7, locked fresh set), then surveys unseen synthetic
// names. No model, no network. The three corpora were used while developing this change, so the
// numbers are development numbers, not a held-out result.
// Usage: pnpm eval:repair:strict    (or: node tools/eval/repair-strict.ts)
// Writes build/repair-strict.json (ignored by git). It never touches lab/*.json or the frozen baselines.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baselineRepair, contextRanker, physicalRepair, WORDS } from '../../packages/medium/src/index.ts';
import { mulberry32 } from '../../packages/channel/src/index.ts';
import { compareRanker, report, sets } from './repair-ranker.ts';

const LABELS = { reference: 'ranked', ranked: 'strict' } as const;

/** Unseen synthetic surnames: seeded consonant/vowel syllables that are not in the word list. */
export function syntheticNames(count = 300, seed = 90210): string[] {
  const rng = mulberry32(seed);
  const C = 'BCDFGHJKLMNPRSTVWZ', V = 'AEIOU';
  const pick = (s: string) => s[Math.floor(rng() * s.length)];
  const out: string[] = [];
  while (out.length < count) {
    const n = 2 + Math.floor(rng() * 2);
    let w = '';
    for (let i = 0; i < n; i++) w += pick(C) + pick(V);
    if (rng() < 0.5) w += pick('LNRST');
    if (!WORDS.has(w) && !out.includes(w)) out.push(w);
  }
  return out;
}

const TEMPLATES = ['THIS IS X GA', 'MR X CAN COME AT NOON GA', 'PLEASE ASK FOR X GA', 'MY NAME IS X GA'];

export interface NameSurvey {
  names: number;
  sentences: number;
  digitsDefault: number;
  digitsStrict: number;
  examplesDefault: string[];
}

/** Clean sentences with an unknown name: how many come out containing digits? */
export function surveyNames(names = syntheticNames()): NameSurvey {
  const s: NameSurvey = { names: names.length, sentences: 0, digitsDefault: 0, digitsStrict: 0, examplesDefault: [] };
  for (const n of names) {
    for (const t of TEMPLATES) {
      const text = t.replace('X', n);
      s.sentences++;
      const d = baselineRepair(text);
      if (/\d/.test(d)) {
        s.digitsDefault++;
        if (s.examplesDefault.length < 5) s.examplesDefault.push(`${text} -> ${d}`);
      }
      if (/\d/.test(baselineRepair(text, { strictShift: true }))) s.digitsStrict++;
    }
  }
  return s;
}

function main() {
  const ranked = contextRanker();
  const strict = { ...contextRanker(), strictShift: true };
  const results = sets().map((s) => compareRanker(s.name, s.cases, { reference: ranked, ranked: strict }));
  const out: string[] = [report(results, LABELS)];
  for (const s of sets()) {
    const clean = s.cases.filter((c) => c.kind === 'clean');
    if (!clean.length) continue;
    const bad = clean.filter((c) => physicalRepair(c.chars, strict).text.replace(/\u0007/g, 'S') !== c.clean);
    out.push(`${s.name}: clean controls changed by strict: ${bad.length}/${clean.length}`);
  }
  const surv = surveyNames();
  out.push(`Unseen synthetic names: ${surv.names} names x ${TEMPLATES.length} sentences = ${surv.sentences}`);
  out.push(`  sentences with digits after repair: default ${surv.digitsDefault}, strictShift ${surv.digitsStrict}`);
  for (const e of surv.examplesDefault) out.push(`  default example: ${e}`);
  const dir = fileURLToPath(new URL('../../build/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'repair-strict.json', JSON.stringify({ generatedAt: new Date().toISOString(), note: 'Opt-in experiment. Corpora were used for development. lab/*.json unchanged.', labels: LABELS, results, survey: surv }, null, 2) + '\n');
  console.log(out.join('\n'));
  console.log('Wrote build/repair-strict.json');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
