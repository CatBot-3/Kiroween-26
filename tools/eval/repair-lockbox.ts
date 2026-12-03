// LB-3 one-shot lockbox: independent check of the locked d9d18b5 repair candidates.
// NEW SYNTHETIC DATA written after algorithm development. Not externally blinded: the author knew the
// candidates and the earlier failure classes. Strings, fields, channel points, seeds and the summary
// criteria below were fixed and hashed (repair-lockbox.manifest.json) BEFORE any arm ran.
//   pnpm eval:repair:lockbox -- --lock   write the manifest (runs no arm, decodes nothing)
//   pnpm eval:repair:lockbox             verify the manifest, run once, write lab/evidence/repair-lockbox.json
// A second run refuses to overwrite the result. No candidate, threshold or earlier eval is changed here.
// Pipeline per trial: encodeText -> simulateChannel -> decodeSamples (actual decoder confidence).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { simulateChannel } from '../../packages/channel/src/index.ts';
import { cer, decodeSamples, encodeText } from '../../packages/modem/src/index.ts';
import { baselineRepair, physicalRepair, type RxChar } from '../../packages/medium/src/index.ts';
import { ARMS } from './repair-names-selective.ts';

export interface LockMessage {
  id: string;
  group: 'main' | 'control';
  text: string;
  /** Protected fields: names, numbers and clock times that must survive as whole tokens. */
  fields: string[];
}

export const MESSAGES: LockMessage[] = [
  { id: 'm01', group: 'main', text: 'HI THIS IS OKONKWO FROM THE PHARMACY YOUR ORDER IS READY GA', fields: ['OKONKWO'] },
  { id: 'm02', group: 'main', text: 'GOOD MORNING BILL HERE I CAN COME AT 8:45 TOMORROW GA', fields: ['BILL', '8:45'] },
  { id: 'm03', group: 'main', text: 'ASK FOR SIOBHAN AT THE FRONT DESK GA', fields: ['SIOBHAN'] },
  { id: 'm04', group: 'main', text: 'THE MEETING WITH DR NGUYEN MOVED TO 2:15 PM GA', fields: ['NGUYEN', '2:15'] },
  { id: 'm05', group: 'main', text: 'MY SISTER JUNE WILL ARRIVE ON FLIGHT 482 AT 6 PM GA', fields: ['JUNE', '482'] },
  { id: 'm06', group: 'main', text: 'PLEASE LEAVE THE KEY WITH MR ZBIGNIEW NEXT DOOR GA', fields: ['ZBIGNIEW'] },
  { id: 'm07', group: 'main', text: 'THE TOTAL IS $128.50 DUE BY THE 15TH GA', fields: ['$128.50'] },
  { id: 'm08', group: 'main', text: 'CALL THE CLINIC AT 555-0187 AND ASK ABOUT THE LAB RESULTS GA', fields: ['555-0187'] },
  { id: 'm09', group: 'main', text: 'THIS IS MAY CAN YOU HOLD A TABLE FOR 4 AT 7:30 GA', fields: ['MAY', '7:30'] },
  { id: 'm10', group: 'main', text: 'WE ARE ON THE THIRD FLOOR SUITE 310 BUILDING C GA', fields: ['310'] },
  { id: 'm11', group: 'main', text: 'NO SCHOOL ON MONDAY BUT THE BUS RUNS AT 7:10 AM GA', fields: ['7:10'] },
  { id: 'm12', group: 'main', text: 'THANK YOU MS PRZYBYLSKI SEE YOU NEXT WEEK SK', fields: ['PRZYBYLSKI'] },
  { id: 'm13', group: 'main', text: 'MY MOTHER HOPE NEEDS A RIDE TO THE CLINIC GA', fields: ['HOPE'] },
  { id: 'm14', group: 'main', text: 'THE PARTS ARRIVED TODAY BUT THE INVOICE SAYS 3 BOXES NOT 5 GA', fields: ['3', '5'] },
  { id: 'm15', group: 'main', text: 'THIS IS MR ALVARADO RETURNING YOUR CALL ABOUT THE LEASE GA', fields: ['ALVARADO'] },
  { id: 'm16', group: 'main', text: 'I CAN NOT HEAR WELL TODAY PLEASE TYPE SLOWLY GA', fields: [] },
  { id: 'm17', group: 'main', text: 'IS DR MBEKI IN ON WEDNESDAY Q GA', fields: ['MBEKI'] },
  { id: 'm18', group: 'main', text: 'SEND IT TO 42 ELM ROAD APT 9 AND CALL WHEN YOU ARE OUTSIDE GA', fields: ['42', '9'] },
  { id: 'm19', group: 'main', text: 'HELLO HASHIMOTO HERE THE DELIVERY IS LATE GA', fields: ['HASHIMOTO'] },
  { id: 'm20', group: 'main', text: 'OK I WILL PAY ON THE 3RD THANK YOU GOODBYE SK', fields: ['3RD'] },
  { id: 'c01', group: 'control', text: 'WILL YOU BE HOME AT 5:00 GA', fields: ['5:00'] },
  { id: 'c02', group: 'control', text: 'THIS IS KWAME THE MEETING IS AT 9 AM GA', fields: ['KWAME', '9'] },
  { id: 'c03', group: 'control', text: 'THE LONG LINE AT THE BANK WAS SLOW TODAY GA', fields: [] },
  { id: 'c04', group: 'control', text: 'CALL ME AT 555-0123 AFTER 6 PM GA', fields: ['555-0123', '6'] },
  { id: 'c05', group: 'control', text: 'THANK YOU FOR CALLING GOODBYE SK', fields: [] },
  { id: 'c06', group: 'control', text: 'DR YU SAYS THE TEST IS NORMAL GA', fields: ['YU'] },
  { id: 'c07', group: 'control', text: 'THE TRAIN LEAVES AT 11:20 AND ARRIVES AT 1:05 GA', fields: ['11:20', '1:05'] },
  { id: 'c08', group: 'control', text: 'APRIL AND AUGUST ARE BOTH BUSY MONTHS GA', fields: ['APRIL', 'AUGUST'] },
  { id: 'c09', group: 'control', text: 'PLEASE BRING 2 FORMS AND YOUR ID GA', fields: ['2'] },
  { id: 'c10', group: 'control', text: 'THIS IS NIKOLAI AND I HAVE A QUESTION GA', fields: ['NIKOLAI'] },
];

/** Channel points. 'clean' is a no-noise control; the rest add noise and 2% frame dropouts. */
export const POINTS = [
  { id: 'clean', snrDb: undefined as number | undefined, dropout: 0, seeds: 1 },
  { id: 'snr12', snrDb: 12, dropout: 0.02, seeds: 5 },
  { id: 'snr8', snrDb: 8, dropout: 0.02, seeds: 5 },
  { id: 'snr5', snrDb: 5, dropout: 0.02, seeds: 5 },
];
export const SEED_BASE = 880011; // trial seed = SEED_BASE + 10007 * pointIndex + 101 * messageIndex + s
export const SAMPLE_RATE = 8000;
export const ARM_IDS = ['rule', 'strict', 'frozen', 'selective'] as const;
export type Arm = (typeof ARM_IDS)[number];

export const CRITERIA = {
  unit: 'one trial = one message through one channel point and one seed; text is sent once, no retries',
  intactDecode: 'raw decoder text equals sent text (after clean()); any change by an arm is a wrong edit',
  reported: [
    'per arm, per channel point and group: exact sentences, CER (char errors / sent chars), intact decodes altered, truly changed text (output != raw) split into now-exact / still-wrong, damaged-decode exact',
    'arm vs offline rule: newly exact (arm exact, rule not) and regressed (rule exact, arm not)',
    'protected fields: a field is kept if it appears as a whole space-delimited token in the output (separate metric)',
  ],
  recommendation:
    'An arm is DEMO-eligible only if, pooled over noisy points: intact decodes altered <= 2%, and 0 altered on the clean point, and exact >= offline rule, and CER <= offline rule, and regressed <= newly exact. Otherwise EXPERIMENTAL only. Rule is the reference, not a candidate. No threshold is adjusted after results.',
  oracle: 'No arm reads the sent text or damage position; the sent text is used only to score.',
};

const MANIFEST_URL = new URL('./repair-lockbox.manifest.json', import.meta.url);
const RESULT_URL = new URL('../../lab/evidence/repair-lockbox.json', import.meta.url);

export const spec = () => ({ messages: MESSAGES, points: POINTS, seedBase: SEED_BASE, sampleRate: SAMPLE_RATE, arms: ARM_IDS, criteria: CRITERIA });
export const specHash = () => createHash('sha256').update(JSON.stringify(spec())).digest('hex');

const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();
const SRC = [
  'packages/medium/src/repair.ts', 'packages/medium/src/physical.ts', 'packages/medium/src/context.ts', 'packages/medium/src/words.ts',
  'tools/eval/repair-names-selective.ts',
];
const fileHashes = () =>
  Object.fromEntries(SRC.map((f) => [f, createHash('sha256').update(readFileSync(fileURLToPath(new URL('../../' + f, import.meta.url)))).digest('hex')]));

const run = (chars: RxChar[], arm: Arm): string =>
  arm === 'rule' ? clean(baselineRepair(chars.map((c) => c.ch).join(''))) : clean(physicalRepair(chars, ARMS[arm]).text);

const hasField = (out: string, f: string) => out.split(' ').includes(f);

interface Cell {
  trials: number;
  chars: number;
  intact: number;
  rawErrors: number;
  perArm: Record<Arm, { exact: number; errors: number; intactAltered: number; changed: number; changedExact: number; changedWrong: number; damagedExact: number; newVsRule: number; regressedVsRule: number; fieldsKept: number; fieldsTotal: number }>;
}
const arm0 = () => ({ exact: 0, errors: 0, intactAltered: 0, changed: 0, changedExact: 0, changedWrong: 0, damagedExact: 0, newVsRule: 0, regressedVsRule: 0, fieldsKept: 0, fieldsTotal: 0 });
const cell = (): Cell => ({ trials: 0, chars: 0, intact: 0, rawErrors: 0, perArm: Object.fromEntries(ARM_IDS.map((a) => [a, arm0()])) as Cell['perArm'] });

function execute() {
  const cells: Record<string, Cell> = {};
  const examples: Record<string, string[]> = { regressedVsRule: [], newVsRule: [], intactAltered: [] };
  const trials: unknown[] = [];
  POINTS.forEach((p, pi) => {
    MESSAGES.forEach((m, mi) => {
      const sig = encodeText(m.text, { sampleRate: SAMPLE_RATE });
      for (let s = 0; s < p.seeds; s++) {
        const cfg = p.snrDb === undefined ? { dropout: 0 } : { snrDb: p.snrDb, dropout: p.dropout };
        const rx = simulateChannel(sig, SAMPLE_RATE, cfg, SEED_BASE + 10007 * pi + 101 * mi + s);
        const chars: RxChar[] = [];
        for (const e of decodeSamples(rx, { sampleRate: SAMPLE_RATE })) if (e.kind === 'char') chars.push({ ch: e.char, code: e.code, shift: e.shift, confidence: e.confidence });
        const raw = clean(chars.map((c) => c.ch).join(''));
        const outs = Object.fromEntries(ARM_IDS.map((a) => [a, run(chars, a)])) as Record<Arm, string>;
        const intact = raw === m.text;
        for (const key of [`${p.id}/${m.group}`, `${p.id}/all`, `noisy/${m.group}`, `noisy/all`]) {
          if (key.startsWith('noisy') && p.id === 'clean') continue;
          const c = (cells[key] ??= cell());
          c.trials++;
          c.chars += m.text.length;
          if (intact) c.intact++;
          c.rawErrors += cer(m.text, raw).errors;
          for (const a of ARM_IDS) {
            const o = outs[a];
            const r = c.perArm[a];
            r.errors += cer(m.text, o).errors;
            const ok = o === m.text;
            if (ok) r.exact++;
            if (!intact && ok) r.damagedExact++;
            if (intact && !ok) r.intactAltered++;
            if (o !== raw) {
              r.changed++;
              if (ok) r.changedExact++;
              else r.changedWrong++;
            }
            if (a !== 'rule') {
              const ruleOk = outs.rule === m.text;
              if (ok && !ruleOk) r.newVsRule++;
              if (!ok && ruleOk) r.regressedVsRule++;
            }
            r.fieldsTotal += m.fields.length;
            r.fieldsKept += m.fields.filter((f) => hasField(o, f)).length;
          }
        }
        for (const a of ARM_IDS.filter((x) => x !== 'rule')) {
          const ruleOk = outs.rule === m.text;
          if (outs[a] !== m.text && ruleOk && examples.regressedVsRule.length < 12) examples.regressedVsRule.push(`${p.id} ${a}: ${m.text} | ${outs[a]}`);
          if (outs[a] === m.text && !ruleOk && examples.newVsRule.length < 12) examples.newVsRule.push(`${p.id} ${a}: ${m.text} | rule ${outs.rule}`);
          if (intact && outs[a] !== m.text && examples.intactAltered.length < 12) examples.intactAltered.push(`${p.id} ${a}: ${m.text} -> ${outs[a]}`);
        }
        trials.push({ point: p.id, id: m.id, seed: s, raw, outs });
      }
    });
  });
  return { cells, examples, trials };
}

const pct = (x: number, n: number) => (n ? ((100 * x) / n).toFixed(1) : '0.0') + '%';

function recommend(cells: Record<string, Cell>) {
  const noisy = cells['noisy/all'];
  const clean0 = cells['clean/all'];
  const rule = noisy.perArm.rule;
  const out: Record<string, { verdict: string; checks: Record<string, boolean> }> = {};
  for (const a of ARM_IDS.filter((x) => x !== 'rule')) {
    const r = noisy.perArm[a];
    const checks = {
      intactAltered_le_2pct: noisy.intact ? r.intactAltered / noisy.intact <= 0.02 : false,
      cleanPointUnaltered: clean0.perArm[a].intactAltered === 0,
      exact_ge_rule: r.exact >= rule.exact,
      cer_le_rule: r.errors <= rule.errors,
      regressed_le_new: r.regressedVsRule <= r.newVsRule,
    };
    out[a] = { verdict: Object.values(checks).every(Boolean) ? 'DEMO-eligible' : 'EXPERIMENTAL only', checks };
  }
  return out;
}

function main() {
  const lock = process.argv.includes('--lock');
  if (lock) {
    if (existsSync(MANIFEST_URL)) throw new Error('manifest already exists; refusing to relock');
    const m = { locked: 'before any arm ran', note: 'New synthetic data written after algorithm development; not externally blinded.', specSha256: specHash(), messages: MESSAGES.length, main: MESSAGES.filter((x) => x.group === 'main').length, controls: MESSAGES.filter((x) => x.group === 'control').length, trials: MESSAGES.length * POINTS.reduce((n, p) => n + p.seeds, 0), baseCommit: 'd9d18b5', sourceSha256: fileHashes() };
    writeFileSync(MANIFEST_URL, JSON.stringify(m, null, 2) + '\n');
    console.log(`Locked ${m.specSha256}`);
    return;
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_URL, 'utf8'));
  if (manifest.specSha256 !== specHash()) throw new Error('spec differs from the locked manifest');
  const srcNow = fileHashes();
  if (JSON.stringify(srcNow) !== JSON.stringify(manifest.sourceSha256)) throw new Error('candidate source differs from the locked manifest');
  if (existsSync(RESULT_URL)) throw new Error('lockbox already run; refusing to overwrite lab/evidence/repair-lockbox.json');
  const { cells, examples, trials } = execute();
  const rec = recommend(cells);
  const lines: string[] = [`lockbox spec ${manifest.specSha256}`];
  for (const [k, c] of Object.entries(cells)) {
    lines.push(`== ${k}: ${c.trials} trials, ${c.intact} intact decodes, raw CER ${pct(c.rawErrors, c.chars)}`);
    for (const a of ARM_IDS) {
      const r = c.perArm[a];
      lines.push(`  ${a.padEnd(9)} exact ${r.exact}/${c.trials} CER ${pct(r.errors, c.chars)} intact altered ${r.intactAltered}/${c.intact} changed ${r.changed} (now exact ${r.changedExact}, wrong ${r.changedWrong}) damaged exact ${r.damagedExact}/${c.trials - c.intact} new ${r.newVsRule} regressed ${r.regressedVsRule} fields ${r.fieldsKept}/${r.fieldsTotal}`);
    }
  }
  for (const [a, v] of Object.entries(rec)) lines.push(`${a}: ${v.verdict} ${JSON.stringify(v.checks)}`);
  for (const [k, v] of Object.entries(examples)) for (const e of v) lines.push(`  ${k}: ${e}`);
  mkdirSync(fileURLToPath(new URL('../../build/', import.meta.url)), { recursive: true });
  writeFileSync(fileURLToPath(new URL('../../build/repair-lockbox-trials.json', import.meta.url)), JSON.stringify(trials) + '\n');
  writeFileSync(RESULT_URL, JSON.stringify({ generatedAt: new Date().toISOString(), note: 'One-shot lockbox on new synthetic data, not externally blinded. Actual decoder confidence. Development candidates unchanged since d9d18b5.', specSha256: manifest.specSha256, sourceSha256: srcNow, cells, recommendation: rec, examples }, null, 2) + '\n');
  console.log(lines.join('\n'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
