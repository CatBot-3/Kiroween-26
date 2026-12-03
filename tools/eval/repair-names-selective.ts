// LB-3 opt-in: evidence-gated recovery inside a protected name span (`nameRecovery: 'evidence'`).
// Three variants are reported separately, never merged:
//   strict     the rule/strict output (contextRanker + strictShift), no name protection
//   frozen     protectNames 'introductions': a name span is never edited
//   selective  frozen + nameRecovery 'evidence': a span is edited only where per-character
//              confidence below LOW_CONFIDENCE supports one physically valid, unique known word
//
// Confidence is the whole point, and the fixed fixtures have none (every char is a constant 0.9),
// so there are three kinds of evidence, labelled:
//   uniform     constant 0.9. Selective must equal frozen (it has no evidence to act on).
//   injected    CONDITIONAL DIAGNOSTIC. The eval writes confidence by hand. It reads the damage
//               position, which production never does. 'true' puts low confidence on the damaged
//               char (and both neighbours of a lost char); 'decoy' puts it on a different, intact
//               char of the name; 'false-positive' puts it on one char of a CLEAN name, every
//               position in turn. Production code never sees an oracle; only this harness does.
//   real        decoder confidence from the real modem through the channel simulator
//               (encodeText -> simulateChannel -> decodeSamples). Nothing injected.
// Usage: pnpm eval:repair:names:selective   (node tools/eval/repair-names-selective.ts)
// Writes build/repair-names-selective.json (ignored by git). lab/*.json and fixtures are untouched.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { simulateChannel } from '../../packages/channel/src/index.ts';
import { cer, decodeSamples, encodeText, FIGS, LTRS, textToCodes } from '../../packages/modem/src/index.ts';
import { contextRanker, LOW_CONFIDENCE, physicalRepair, type PhysicalOptions, type RxChar } from '../../packages/medium/src/index.ts';
import { compareRanker, report, sets } from './repair-ranker.ts';
import { receiveChars } from './repair-set.ts';
import { syntheticNames } from './repair-strict.ts';
import { DICTIONARY_NAMES, GIVEN_NAMES, INTRO_TEMPLATES, EXPLICIT_TEMPLATES } from './repair-names.ts';

const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();
const LOW = 0.3;

export const ARMS: Record<'strict' | 'frozen' | 'selective', PhysicalOptions> = {
  strict: { ...contextRanker(), strictShift: true },
  frozen: { ...contextRanker(), strictShift: true, protectNames: 'introductions' },
  selective: { ...contextRanker(), strictShift: true, protectNames: 'introductions', nameRecovery: 'evidence' },
};
type ArmName = keyof typeof ARMS;
const ARM_NAMES = Object.keys(ARMS) as ArmName[];
const run = (chars: RxChar[], arm: ArmName) => clean(physicalRepair(chars, ARMS[arm]).text);

const withLow = (chars: RxChar[], at: number[]): RxChar[] => chars.map((c, i) => (at.includes(i) ? { ...c, confidence: LOW } : c));
/** Index in the received stream of the code at `codeIndex` (shift codes print nothing). */
const rxIndex = (codes: number[], codeIndex: number) => codes.slice(0, codeIndex).filter((c) => c !== LTRS && c !== FIGS).length;

interface Damaged {
  text: string;
  chars: RxChar[];
  /** Received indices of the damaged char (a flip) or of the two chars around the gap (a drop). */
  at: number[];
  /** Received indices of the name's characters. */
  name: number[];
}

/** One drop or one bit flip of the n-th letter of the name inside a template. Harness-side only. */
export function damagedName(template: string, name: string, n: number, how: 'drop' | number): Damaged | null {
  const text = template.replace('X', name);
  const codes = textToCodes(text);
  const idx = codes.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
  const start = template.slice(0, template.indexOf('X')).replace(/ /g, '').length;
  const k = idx[start + n];
  const nameIdx = idx.slice(start, start + name.length).map((i) => rxIndex(codes, i));
  const d = [...codes];
  let at: number[];
  if (how === 'drop') {
    d.splice(k, 1);
    const p = rxIndex(d, k);
    at = [p - 1, p];
    const shifted = nameIdx.slice(0, n).concat(nameIdx.slice(n + 1).map((i) => i - 1));
    const chars = receiveChars(d);
    return chars.map((c) => c.ch).join('') === text ? null : { text, chars, at, name: shifted };
  }
  d[k] ^= 1 << how;
  at = [rxIndex(d, k)];
  const chars = receiveChars(d);
  return chars.map((c) => c.ch).join('') === text ? null : { text, chars, at, name: nameIdx };
}

export interface Tally {
  cases: number;
  exact: Record<ArmName, number>;
  /** Strict was exact and the arm is not (the arm lost a recovery). */
  lost: Record<ArmName, number>;
  gained: Record<ArmName, number>;
  errors: Record<ArmName, number>;
  chars: number;
  /** Cases where an arm's name token is wrong and the arm changed the received token (a wrong edit). */
  wrongEdits: Record<ArmName, number>;
}
const tally = (): Tally => ({
  cases: 0,
  exact: { strict: 0, frozen: 0, selective: 0 },
  lost: { strict: 0, frozen: 0, selective: 0 },
  gained: { strict: 0, frozen: 0, selective: 0 },
  errors: { strict: 0, frozen: 0, selective: 0 },
  chars: 0,
  wrongEdits: { strict: 0, frozen: 0, selective: 0 },
});

export type Evidence = 'uniform' | 'true' | 'decoy';

/** Every drop and single-bit flip of each name, 2 explicit-cue templates, under one kind of evidence. */
export function damagedSurvey(names: readonly string[], evidence: Evidence, templates = ['MY NAME IS X AND I NEED HELP GA', 'DR X IS HERE GA']): Tally {
  const t = tally();
  for (const name of names) {
    for (const tpl of templates) {
      for (let n = 0; n < name.length; n++) {
        for (const how of ['drop', 0, 1, 2, 3, 4] as const) {
          const d = damagedName(tpl, name, n, how);
          if (!d) continue;
          let chars = d.chars;
          if (evidence === 'true') chars = withLow(chars, d.at);
          if (evidence === 'decoy') {
            // A different, intact char of the name (the one furthest from the damage).
            const far = d.name.filter((i) => !d.at.includes(i)).sort((a, b) => Math.abs(b - d.at[0]) - Math.abs(a - d.at[0]))[0];
            if (far !== undefined) chars = withLow(chars, [far]);
          }
          t.cases++;
          t.chars += d.text.length;
          const outs = Object.fromEntries(ARM_NAMES.map((a) => [a, run(chars, a)])) as Record<ArmName, string>;
          const raw = clean(chars.map((c) => c.ch).join(''));
          for (const a of ARM_NAMES) {
            t.errors[a] += cer(d.text, outs[a]).errors;
            if (outs[a] === d.text) t.exact[a]++;
            else if (outs[a] !== raw) t.wrongEdits[a]++;
            if (a !== 'strict') {
              if (outs.strict === d.text && outs[a] !== d.text) t.lost[a]++;
              if (outs.strict !== d.text && outs[a] === d.text) t.gained[a]++;
            }
          }
        }
      }
    }
  }
  return t;
}

export interface FalsePositives {
  /** Clean name sentences x every single-character low-confidence injection. */
  sentences: number;
  changed: Record<ArmName, number>;
  examples: string[];
}

/** A clean name with one char marked low-confidence anywhere in it. Any change is a wrong edit. */
export function falsePositives(names: readonly string[], templates = [...EXPLICIT_TEMPLATES, ...INTRO_TEMPLATES]): FalsePositives {
  const r: FalsePositives = { sentences: 0, changed: { strict: 0, frozen: 0, selective: 0 }, examples: [] };
  for (const name of names) {
    for (const tpl of templates) {
      const text = tpl.replace('X', name);
      const codes = textToCodes(text);
      const base = receiveChars(codes);
      const start = base.map((c) => c.ch).join('').indexOf(name, tpl.indexOf('X') > 0 ? tpl.indexOf('X') - 1 : 0);
      for (let n = 0; n < name.length; n++) {
        const chars = withLow(base, [start + n]);
        r.sentences++;
        for (const a of ARM_NAMES) {
          const out = run(chars, a);
          if (out !== text) {
            r.changed[a]++;
            if (a === 'selective' && r.examples.length < 8) r.examples.push(`${text} (low conf on '${name[n]}') -> ${out}`);
          }
        }
      }
    }
  }
  return r;
}

export interface Real {
  trials: number;
  intact: { n: number; changed: Record<ArmName, number>; lowChars: number };
  nameDamaged: { n: number; exact: Record<ArmName, number>; withLowEvidence: number; selectiveEdited: number; selectiveRight: number };
  other: number;
  sentenceExact: Record<ArmName, number>;
}

/** Real modem + channel: decoder confidence, no injection. */
export function realChannel(names: readonly string[], snrs = [3, 6, 9, 12], seeds = 40, tpl = 'MY NAME IS X AND I NEED HELP GA'): Real {
  const r: Real = {
    trials: 0,
    intact: { n: 0, changed: { strict: 0, frozen: 0, selective: 0 }, lowChars: 0 },
    nameDamaged: { n: 0, exact: { strict: 0, frozen: 0, selective: 0 }, withLowEvidence: 0, selectiveEdited: 0, selectiveRight: 0 },
    other: 0,
    sentenceExact: { strict: 0, frozen: 0, selective: 0 },
  };
  for (const name of names) {
    const text = tpl.replace('X', name);
    const sig = encodeText(text, { sampleRate: 8000 });
    const ni = text.split(' ').indexOf(name);
    for (const snr of snrs) {
      for (let s = 0; s < seeds; s++) {
        const rx = simulateChannel(sig, 8000, { snrDb: snr, dropout: 0.02 }, 7919 * snr + 31 * s + name.length);
        const chars: RxChar[] = [];
        for (const e of decodeSamples(rx, { sampleRate: 8000 })) if (e.kind === 'char') chars.push({ ch: e.char, code: e.code, shift: e.shift, confidence: e.confidence });
        const raw = clean(chars.map((c) => c.ch).join(''));
        r.trials++;
        const outs = Object.fromEntries(ARM_NAMES.map((a) => [a, run(chars, a)])) as Record<ArmName, string>;
        for (const a of ARM_NAMES) if (outs[a] === text) r.sentenceExact[a]++;
        const rt = raw.split(' ');
        const others = (t: string[]) => t.filter((_, i) => i !== ni).join(' ');
        if (raw === text) {
          r.intact.n++;
          const lowIn = chars.filter((c) => c.confidence < LOW_CONFIDENCE).length;
          r.intact.lowChars += lowIn;
          for (const a of ARM_NAMES) if (outs[a] !== text) r.intact.changed[a]++;
        } else if (rt.length === text.split(' ').length && others(rt) === others(text.split(' ')) && rt[ni] !== name) {
          r.nameDamaged.n++;
          // Evidence = some low-confidence char inside the received name token.
          const from = chars.map((c) => c.ch).join('').indexOf(rt[ni]);
          const lowIn = chars.slice(from, from + rt[ni].length).some((c) => c.confidence < LOW_CONFIDENCE);
          if (lowIn) r.nameDamaged.withLowEvidence++;
          for (const a of ARM_NAMES) if (outs[a].split(' ')[ni] === name) r.nameDamaged.exact[a]++;
          const sel = outs.selective.split(' ')[ni];
          if (sel !== rt[ni]) {
            r.nameDamaged.selectiveEdited++;
            if (sel === name) r.nameDamaged.selectiveRight++;
          }
        } else r.other++;
      }
    }
  }
  return r;
}

const pct = (x: number, n: number) => (n ? ((100 * x) / n).toFixed(1) : '0.0') + '%';
const fmt = (t: Tally) =>
  `${t.cases} damaged names | exact ${ARM_NAMES.map((a) => `${a} ${t.exact[a]} (${pct(t.exact[a], t.cases)})`).join(', ')} | lost vs strict: frozen ${t.lost.frozen}, selective ${t.lost.selective} | gained vs strict: frozen ${t.gained.frozen}, selective ${t.gained.selective} | wrong edits: ${JSON.stringify(t.wrongEdits)} | char errors (of ${t.chars}): ${JSON.stringify(t.errors)}`;

function main() {
  const out: string[] = [];
  out.push('=== 1. Development corpora (seed 2026, seed 7, fresh). UNIFORM confidence 0.9: selective has no evidence, so it equals frozen by construction. Limitations: fixed fixtures; both were read while developing earlier steps. ===');
  for (const arm of ['frozen', 'selective'] as const) {
    const res = sets().map((s) => compareRanker(s.name, s.cases, { reference: ARMS.strict, ranked: ARMS[arm] }));
    out.push(`-- ${arm} vs strict`);
    out.push(report(res, { reference: 'strict', ranked: arm }));
  }
  const seeds = syntheticNames(300, 31337);
  const oov = [...GIVEN_NAMES, ...seeds.slice(0, 40)];
  const dict = [...DICTIONARY_NAMES];
  const results: Record<string, unknown> = {};
  for (const [label, names] of [['names that are also dictionary words', dict], ['out-of-vocabulary names', oov]] as const) {
    for (const ev of ['uniform', 'true', 'decoy'] as const) {
      const t = damagedSurvey(names, ev);
      results[`${label} / ${ev}`] = t;
      const tag = ev === 'uniform' ? 'uniform confidence (no evidence)' : ev === 'true' ? 'INJECTED true evidence (conditional diagnostic, reads damage position)' : 'INJECTED decoy evidence on an intact char (conditional diagnostic)';
      out.push(`=== 2. ${label}, ${tag} ===`);
      out.push('  ' + fmt(t));
    }
  }
  const fpNames = [...GIVEN_NAMES, ...seeds.slice(0, 100), ...dict];
  const fp = falsePositives(fpNames);
  results.falsePositives = fp;
  out.push(`=== 3. INJECTED false-positive: ${fp.sentences} clean name sentences, one low-confidence char each (every position), any change is wrong ===`);
  out.push(`  changed: ${JSON.stringify(fp.changed)}`);
  for (const e of fp.examples) out.push(`  selective example: ${e}`);
  const real = realChannel([...dict, ...GIVEN_NAMES.slice(0, 20)]);
  results.realChannel = real;
  out.push('=== 4. REAL decoder confidence (modem + channel simulator, 3-12 dB, 2% dropouts), no injection ===');
  out.push(`  trials ${real.trials}; sentence exact: ${JSON.stringify(real.sentenceExact)}`);
  out.push(`  decoded intact (${real.intact.n}; ${real.intact.lowChars} low-confidence chars on intact text): changed by arm ${JSON.stringify(real.intact.changed)}`);
  out.push(`  name token damaged, rest intact (${real.nameDamaged.n}; ${real.nameDamaged.withLowEvidence} with a low-confidence char in the name): name exact ${JSON.stringify(real.nameDamaged.exact)}; selective edits ${real.nameDamaged.selectiveEdited}, of which right ${real.nameDamaged.selectiveRight}`);
  out.push(`  other damage (cue or other words): ${real.other}`);
  const dir = fileURLToPath(new URL('../../build/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'repair-names-selective.json', JSON.stringify({ generatedAt: new Date().toISOString(), note: 'Opt-in experiment. injected = conditional diagnostic. lab/*.json unchanged.', results }, null, 2) + '\n');
  console.log(out.join('\n'));
  console.log('Wrote build/repair-names-selective.json');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
