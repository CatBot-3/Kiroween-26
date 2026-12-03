// LB-3 repair eval: how often the repaired text equals the clean text.
// Usage: node tools/eval/repair.ts            (offline baseline only)
//        with a provider configured by "pnpm bridge:setup", the LLM is evaluated too (uses your key)
//        --hybrid: also score the opt-in hybrid (rules + accepted model words) on the same model
//        outputs. Reported separately from the pure model and the rules. Writes lab/repair-hybrid.json
//        instead, so the standard lab/repair.json and the saved evidence are not overwritten.
// Writes lab/repair.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baselineRepair, buildRepairInput, hybridRepair, type RxChar } from '../../packages/medium/src/index.ts';
import { cer, charToCode, type Shift } from '../../packages/modem/src/index.ts';
import { SYNTHETIC_CONFIDENCE, buildRepairSet, type RepairCase } from './repair-set.ts';
import { runMediumTurn, type PipelineDeps } from '../../apps/bridge/src/pipeline.ts';

export interface RepairerResult {
  name: string;
  cases: number;
  exact: number;
  exactRate: number;
  cerBefore: number;
  cerAfter: number;
  byKind: Record<string, { cases: number; exact: number }>;
  failures: Array<{ kind: string; clean: string; garbled: string; repaired: string }>;
}

const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();

export async function evaluate(name: string, repair: (c: RepairCase) => Promise<string> | string, cases = buildRepairSet()): Promise<RepairerResult> {
  let exact = 0, eb = 0, ea = 0, n = 0;
  const byKind: RepairerResult['byKind'] = {};
  const failures: RepairerResult['failures'] = [];
  for (const c of cases) {
    const repaired = clean(await repair(c));
    const ok = repaired === c.clean;
    byKind[c.kind] ??= { cases: 0, exact: 0 };
    byKind[c.kind].cases++;
    if (ok) {
      exact++;
      byKind[c.kind].exact++;
    } else failures.push({ kind: c.kind, clean: c.clean, garbled: c.garbled, repaired });
    eb += cer(c.clean, clean(c.garbled)).errors;
    ea += cer(c.clean, repaired).errors;
    n += c.clean.length;
  }
  return { name, cases: cases.length, exact, exactRate: exact / cases.length, cerBefore: eb / n, cerAfter: ea / n, byKind, failures };
}

/**
 * Text-only proxy for cases without code metadata: each character's page is the one it is
 * printed on, a space keeps the previous page, confidence is a synthetic 0.9. It cannot
 * recover a figures character that prints like a letter, so it is not browser equivalence.
 */
function charsFromText(text: string): RxChar[] {
  let shift: Shift = 'LTRS';
  return [...text].map((ch) => {
    const found = ch === '\u0007' ? { code: 5, page: 'FIGS' as Shift | 'both' } : charToCode(ch);
    if (found && found.page !== 'both') shift = found.page;
    return { ch, code: found?.code ?? 0, shift, confidence: SYNTHETIC_CONFIDENCE };
  });
}

/**
 * `modelTexts`, when given, receives the model's repaired text for each case in order ('' for a
 * fallback or error), so another scorer can use the same model outputs without a second run.
 */
export async function evaluateProvider(deps: PipelineDeps, name: string, cases = buildRepairSet(), modelTexts?: string[]) {
  const outcomes = { provider: 0, fallback: 0, error: 0 };
  const result = await evaluate(name, async (c) => {
    let providerText = '';
    let failed = false;
    await runMediumTurn(
      { mode: 'helper', task: 'repair', history: [], turn: buildRepairInput(c.chars ?? charsFromText(c.garbled)) },
      deps,
      (e) => {
        if (e.event === 'repaired' && e.data.source === 'provider') providerText = e.data.text;
        if (e.event === 'error') failed = true;
      },
    );
    if (failed) {
      outcomes.error++;
      modelTexts?.push('');
      return '';
    }
    modelTexts?.push(providerText);
    if (providerText) outcomes.provider++;
    else outcomes.fallback++;
    return providerText;
  }, cases);
  return { ...result, outcomes };
}

/** Score hybridRepair on stored model outputs (one per case, in order). No model call. */
export async function evaluateHybrid(modelTexts: string[], name: string, cases = buildRepairSet()) {
  if (modelTexts.length !== cases.length) throw new Error('one model text per case is required');
  let accepted = 0, rejected = 0, i = 0;
  const result = await evaluate(name, (c) => {
    const r = hybridRepair(buildRepairInput(c.chars ?? charsFromText(c.garbled)), modelTexts[i++]);
    accepted += r.accepted;
    rejected += r.rejected;
    return r.text;
  }, cases);
  return { ...result, hybrid: { accepted, rejected } };
}

async function main() {
  const withHybrid = process.argv.includes('--hybrid');
  const results: RepairerResult[] = [
    await evaluate('baseline (offline, no model), seed 2026: rules were tuned on this set', (c) => baselineRepair(c.garbled)),
    // Same sentences, different corruptions: partly held out (the sentences were seen while tuning).
    await evaluate('baseline (offline, no model), seed 7: held-out corruptions', (c) => baselineRepair(c.garbled), buildRepairSet(7)),
  ];
  // Uses the bridge's configured provider (apps/bridge/.env or the environment).
  const { loadEnvFile } = await import('../../apps/bridge/src/envFile.ts');
  loadEnvFile();
  let llmNote = 'LLM repair not run: configure a provider with "pnpm bridge:setup" (MEDIUM_PROVIDER other than mock).';
  const { loadConfig, usesCustomEndpoint } = await import('../../apps/bridge/src/config.ts');
  const cfg = loadConfig();
  if (cfg.provider !== 'mock') {
    const { makeProvider } = await import('../../apps/bridge/src/providers/index.ts');
    const provider = makeProvider(cfg);
    const label = usesCustomEndpoint(cfg) ? 'custom endpoint' : cfg.provider;
    const modelTexts: string[] = [];
    // Pure model: hybridRepair is not passed to the pipeline here, whatever the environment says.
    const run = await evaluateProvider({ provider, maxTokens: cfg.maxTokens, timeoutMs: cfg.timeoutMs }, `llm (${label}, ${cfg.model})`, buildRepairSet(), modelTexts);
    results.push(run);
    if (withHybrid) results.push(await evaluateHybrid(modelTexts, `hybrid (rules + accepted model words, same outputs as the pure model above)`));
    const { provider: responses, error, fallback } = run.outcomes;
    llmNote = `${label} (${cfg.model}) produced ${responses}/${run.cases} repairs. ${error} provider errors and ${fallback} baseline fallbacks count as missing answers.`;
  }
  const out = { generatedAt: new Date().toISOString(), target: 0.8, note: llmNote, results };
  const dir = fileURLToPath(new URL('../../lab/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + (withHybrid ? 'repair-hybrid.json' : 'repair.json'), JSON.stringify(out, null, 2) + '\n');
  for (const r of results) {
    console.log(`${r.name}: ${r.exact}/${r.cases} exact (${(r.exactRate * 100).toFixed(0)}%), CER ${(r.cerBefore * 100).toFixed(1)}% -> ${(r.cerAfter * 100).toFixed(1)}%`);
    for (const [k, v] of Object.entries(r.byKind)) console.log(`  ${k}: ${v.exact}/${v.cases}`);
  }
  console.log(llmNote);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
