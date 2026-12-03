// LB-3 repair eval: how often the repaired text equals the clean text.
// Usage: node tools/eval/repair.ts            (offline baseline only)
//        with a provider configured by "pnpm bridge:setup", the LLM is evaluated too (uses your key)
// Writes lab/repair.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baselineRepair } from '../../packages/medium/src/index.ts';
import { cer } from '../../packages/modem/src/index.ts';
import { buildRepairSet, type RepairCase } from './repair-set.ts';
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

export async function evaluateProvider(deps: PipelineDeps, name: string, cases = buildRepairSet()) {
  const outcomes = { provider: 0, fallback: 0, error: 0 };
  const result = await evaluate(name, async (c) => {
    let providerText = '';
    let failed = false;
    await runMediumTurn(
      { mode: 'helper', task: 'repair', history: [], turn: { raw: c.garbled, confidence: [...c.garbled].map(() => 0.9), candidates: [] } },
      deps,
      (e) => {
        if (e.event === 'repaired' && e.data.source === 'provider') providerText = e.data.text;
        if (e.event === 'error') failed = true;
      },
    );
    if (failed) {
      outcomes.error++;
      return '';
    }
    if (providerText) outcomes.provider++;
    else outcomes.fallback++;
    return providerText;
  }, cases);
  return { ...result, outcomes };
}

async function main() {
  const results: RepairerResult[] = [
    await evaluate('baseline (offline, no model), seed 2026: rules were tuned on this set', (c) => baselineRepair(c.garbled)),
    // Same sentences, different corruptions: partly held out (the sentences were seen while tuning).
    await evaluate('baseline (offline, no model), seed 7: held-out corruptions', (c) => baselineRepair(c.garbled), buildRepairSet(7)),
  ];
  // Uses the bridge's configured provider (apps/bridge/.env or the environment).
  const { loadEnvFile } = await import('../../apps/bridge/src/envFile.ts');
  loadEnvFile();
  let llmNote = 'LLM repair not run: configure a provider with "pnpm bridge:setup" (MEDIUM_PROVIDER other than mock).';
  const { loadConfig } = await import('../../apps/bridge/src/config.ts');
  const cfg = loadConfig();
  if (cfg.provider !== 'mock') {
    const { makeProvider } = await import('../../apps/bridge/src/providers/index.ts');
    const provider = makeProvider(cfg);
    const run = await evaluateProvider({ provider, maxTokens: cfg.maxTokens, timeoutMs: cfg.timeoutMs }, `llm (${cfg.provider}, ${cfg.model})`);
    results.push(run);
    const { provider: responses, error, fallback } = run.outcomes;
    llmNote = `${cfg.provider} (${cfg.model}) produced ${responses}/${run.cases} repairs. ${error} provider errors and ${fallback} baseline fallbacks count as missing answers.`;
  }
  const out = { generatedAt: new Date().toISOString(), target: 0.8, note: llmNote, results };
  const dir = fileURLToPath(new URL('../../lab/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'repair.json', JSON.stringify(out, null, 2) + '\n');
  for (const r of results) {
    console.log(`${r.name}: ${r.exact}/${r.cases} exact (${(r.exactRate * 100).toFixed(0)}%), CER ${(r.cerBefore * 100).toFixed(1)}% -> ${(r.cerAfter * 100).toFixed(1)}%`);
    for (const [k, v] of Object.entries(r.byKind)) console.log(`  ${k}: ${v.exact}/${v.cases}`);
  }
  console.log(llmNote);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
