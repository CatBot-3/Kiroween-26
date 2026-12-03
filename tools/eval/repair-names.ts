// LB-3 opt-in comparison: the current strict output (contextRanker + strictShift, named reference)
// against the same repairer with `protectNames` ('explicit' and 'introductions'), on
//   1. the three existing corpora (seed 2026, seed 7, locked fresh). They were used while developing
//      earlier steps and their misses were read, so these are DEVELOPMENT numbers, not held out;
//   2. independent generated clean controls: unseen synthetic names and a list of ordinary given
//      names, in cue templates (must come back exactly as sent);
//   3. damaged ordinary words outside a name context, and beside a cue (must not change);
//   4. the cost: damaged names, exhaustively (every drop and every single bit flip of the name),
//      where protection freezes a name that the existing repair might have fixed.
// No model, no network, no benchmark answer or name is listed. Only generated data is added.
// Usage: pnpm eval:repair:names    (or: node tools/eval/repair-names.ts)
// Writes build/repair-names.json (ignored by git). It never touches lab/*.json or the frozen baselines.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cer, FIGS, LTRS, textToCodes } from '../../packages/modem/src/index.ts';
import { mulberry32 } from '../../packages/channel/src/index.ts';
import { baselineRepair, contextRanker, physicalRepair, WORDS, type NameProtection, type PhysicalOptions } from '../../packages/medium/src/index.ts';
import { compareRanker, report, sets, type ArmResult } from './repair-ranker.ts';
import { receiveChars } from './repair-set.ts';
import { syntheticNames } from './repair-strict.ts';

const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();

export const referenceArm = (): PhysicalOptions => ({ ...contextRanker(), strictShift: true });
export const protectedArm = (level: NameProtection): PhysicalOptions => ({ ...contextRanker(), strictShift: true, protectNames: level });

/** Ordinary given names and surnames written for this eval; none is a name from a fixed corpus. */
export const GIVEN_NAMES = [
  'KIM', 'BEN', 'TIM', 'ROY', 'SUE', 'LIN', 'MAI', 'ALI', 'ABE', 'ARI', 'AL', 'YU', 'ONG', 'WADE', 'OSCAR', 'NADIA', 'BRENDA',
  'KWAME', 'PRIYA', 'OKAFOR', 'HUGO', 'TOMAS', 'TOM', 'DAN', 'JAN', 'ERIK', 'KARL', 'NORA', 'OMAR', 'LENA', 'IVAN', 'YUKI',
  'ELI', 'IRA', 'TESS', 'DEV', 'RAJ', 'NIA', 'LUZ', 'MIA', 'ZOE', 'ED', 'SANDRA', 'FELIX', 'GRETA', 'HASAN', 'INGRID', 'JORGE',
  'LEILA', 'MURAT', 'NIKOLAI',
];
export const EXPLICIT_TEMPLATES = ['MY NAME IS X GA', 'NAME IS X GA', 'DR X GA', 'MR X CAN COME AT NOON GA', 'MRS X IS HERE GA', 'MS X WILL CALL BACK GA', 'PROF X TEACHES TODAY GA'];
export const INTRO_TEMPLATES = ['THIS IS X GA', 'HELLO THIS IS X CALLING ABOUT THE BILL GA', 'HI THIS IS X GA'];
/** Names that are also in the built-in word list: damage to these can be undone by the dictionary. */
export const DICTIONARY_NAMES = ['WILL', 'BILL', 'MAY', 'JUNE', 'APRIL', 'AUGUST', 'HOPE', 'LONG', 'CASE'].filter((w) => WORDS.has(w));
const ALL_TEMPLATES = [...EXPLICIT_TEMPLATES, ...INTRO_TEMPLATES];

/** The text with one of its letter codes dropped or one bit flipped, as the decoder prints it. */
export function damageAt(text: string, n: number, how: 'drop' | number) {
  const codes = textToCodes(text);
  const idx = codes.map((x, i) => (x !== LTRS && x !== FIGS && x !== 4 ? i : -1)).filter((i) => i >= 0);
  if (how === 'drop') codes.splice(idx[n], 1);
  else codes[idx[n]] ^= 1 << how;
  return { chars: receiveChars(codes), count: idx.length };
}

export interface CleanControls {
  sentences: number;
  /** Clean sentences the arm changed (a clean sentence must come back as sent). */
  changed: Record<string, number>;
  examples: string[];
}

/** Clean names in cue templates. The existing repair changes some; the protected arms must not. */
export function cleanControls(names: string[]): CleanControls {
  const arms: Record<string, PhysicalOptions> = { strict: referenceArm(), explicit: protectedArm('explicit'), introductions: protectedArm('introductions') };
  const r: CleanControls = { sentences: 0, changed: { strict: 0, explicit: 0, introductions: 0, 'explicit (explicit-cue templates only)': 0 }, examples: [] };
  for (const n of names) {
    for (const t of ALL_TEMPLATES) {
      const text = t.replace('X', n);
      const chars = receiveChars(textToCodes(text));
      r.sentences++;
      for (const [k, o] of Object.entries(arms)) {
        const out = clean(physicalRepair(chars, o).text);
        if (out !== text) {
          r.changed[k]++;
          if (k === 'strict' && r.examples.length < 6) r.examples.push(`${text} -> ${out}`);
          if (k === 'explicit' && EXPLICIT_TEMPLATES.includes(t)) r.changed['explicit (explicit-cue templates only)']++;
        }
      }
    }
  }
  return r;
}

const ORDINARY = [
  'THE OFFICE OPENS AT NOON GA', 'PLEASE CALL THE DOCTOR TODAY GA', 'MY APPOINTMENT IS ON FRIDAY GA', 'THE BUS WAS LATE THIS MORNING GA',
  'I NEED HELP WITH MY BILL GA', 'WHERE IS THE CLOSEST PHARMACY GA', 'WE WILL SEND THE FORM TOMORROW GA', 'THE WATER IS COLD AND THE ROOM IS DARK GA',
  'CAN YOU CHECK MY ACCOUNT GA', 'THE TRAIN LEAVES AFTER LUNCH GA',
];
const CUE_PREFIXES = ['', 'MY NAME IS KIM AND ', 'DR YU SAYS ', 'HELLO THIS IS TIM AND '];

export interface DamagedOrdinary {
  cases: number;
  beside: number;
  strictExact: number;
  protectedExact: Record<string, number>;
  outputsDiffer: Record<string, number>;
}

/** One damaged ordinary word, outside a name context and beside a cue. Protection must change nothing here. */
export function damagedOrdinary(): DamagedOrdinary {
  const levels: NameProtection[] = ['explicit', 'introductions'];
  const ref = referenceArm();
  const r: DamagedOrdinary = { cases: 0, beside: 0, strictExact: 0, protectedExact: { explicit: 0, introductions: 0 }, outputsDiffer: { explicit: 0, introductions: 0 } };
  for (const sentence of ORDINARY) {
    for (const prefix of CUE_PREFIXES) {
      const text = prefix + sentence;
      // Letter codes of the ordinary part only (the cue prefix is sent clean).
      const skip = prefix.replace(/ /g, '').length;
      const total = text.replace(/ /g, '').length;
      const skipWords = prefix ? prefix.trim().split(' ').length : 0;
      // The clean name in the prefix may be changed by the existing repair; judge the ordinary words only.
      const tail = (o: string) => o.split(' ').slice(skipWords).join(' ');
      for (let n = skip; n < total; n++) {
        for (const how of ['drop', 0, 1, 2, 3, 4] as const) {
          const { chars } = damageAt(text, n, how);
          const base = tail(clean(physicalRepair(chars, ref).text));
          r.cases++;
          if (prefix) r.beside++;
          if (base === sentence) r.strictExact++;
          for (const lv of levels) {
            const out = tail(clean(physicalRepair(chars, protectedArm(lv)).text));
            if (out === sentence) r.protectedExact[lv]++;
            if (out !== base) r.outputsDiffer[lv]++;
          }
        }
      }
    }
  }
  return r;
}

export interface FreezeCost {
  damagedNames: number;
  strictExact: number;
  protectedExact: Record<string, number>;
  /** Strict arm was exact, protected arm is not: the name had been recovered by the existing repair. */
  lost: Record<string, number>;
  gained: Record<string, number>;
  /** Character errors against the clean sentence, summed over all damaged names, and the clean length. */
  errors: Record<string, number>;
  chars: number;
  lostExamples: string[];
}

/** Every drop and every single-bit flip of the name inside an explicit-cue sentence. */
export function freezeCost(names: string[], templates = ['MY NAME IS X AND I NEED HELP GA', 'DR X IS HERE GA']): FreezeCost {
  const ref = referenceArm();
  const levels: NameProtection[] = ['explicit', 'introductions'];
  const r: FreezeCost = { damagedNames: 0, strictExact: 0, protectedExact: { explicit: 0, introductions: 0 }, lost: { explicit: 0, introductions: 0 }, gained: { explicit: 0, introductions: 0 }, errors: { strict: 0, explicit: 0, introductions: 0 }, chars: 0, lostExamples: [] };
  for (const name of names) {
    for (const t of templates) {
      const text = t.replace('X', name);
      const start = t.slice(0, t.indexOf('X')).replace(/ /g, '').length;
      for (let n = start; n < start + name.length; n++) {
        for (const how of ['drop', 0, 1, 2, 3, 4] as const) {
          const { chars } = damageAt(text, n, how);
          if (clean(chars.map((c) => c.ch).join('')) === text) continue; // the flip hit a no-op
          r.damagedNames++;
          const baseText = clean(physicalRepair(chars, ref).text);
          const base = baseText === text;
          r.chars += text.length;
          r.errors.strict += cer(text, baseText).errors;
          if (base) r.strictExact++;
          for (const lv of levels) {
            const pt = clean(physicalRepair(chars, protectedArm(lv)).text);
            r.errors[lv] += cer(text, pt).errors;
            const ok = pt === text;
            if (ok) r.protectedExact[lv]++;
            if (base && !ok) {
              r.lost[lv]++;
              if (lv === 'explicit' && r.lostExamples.length < 6) r.lostExamples.push(`${text} <- ${clean(chars.map((c) => c.ch).join(''))}`);
            }
            if (!base && ok) r.gained[lv]++;
          }
        }
      }
    }
  }
  return r;
}

/** A second, independent clean-control check through the rules only (no physical layer). */
export function rulesOnlyControls(names: string[]) {
  let sentences = 0, strict = 0, prot = 0;
  for (const n of names) for (const t of ALL_TEMPLATES) {
    const text = t.replace('X', n);
    sentences++;
    if (baselineRepair(text, { strictShift: true }) !== text) strict++;
    if (baselineRepair(text, { strictShift: true, protectNames: 'introductions' }) !== text) prot++;
  }
  return { sentences, strict, introductions: prot };
}

const pct = (x: number) => (x * 100).toFixed(2) + '%';

function main() {
  const out: string[] = [];
  const corpora: Record<string, ArmResult[]> = {};
  for (const level of ['explicit', 'introductions'] as const) {
    const results = sets().map((s) => compareRanker(s.name, s.cases, { reference: referenceArm(), ranked: protectedArm(level) }));
    corpora[level] = results;
    out.push(`=== protectNames '${level}' vs strict (development corpora, not held out) ===`);
    out.push(report(results, { reference: 'strict', ranked: level }));
    for (const s of sets()) {
      const c = s.cases.filter((x) => x.kind === 'clean');
      if (!c.length) continue;
      const bad = c.filter((x) => clean(physicalRepair(x.chars, protectedArm(level)).text) !== x.clean);
      out.push(`${s.name}: clean controls not exact under ${level}: ${bad.length}/${c.length}`);
    }
  }
  const seeds = syntheticNames(300, 31337);
  const cc = cleanControls([...GIVEN_NAMES, ...seeds]);
  out.push(`=== Clean controls: ${GIVEN_NAMES.length} given names + ${seeds.length} unseen synthetic names x ${ALL_TEMPLATES.length} cue templates = ${cc.sentences} sentences ===`);
  out.push(`  changed (should be 0): ${JSON.stringify(cc.changed)}`);
  for (const e of cc.examples) out.push(`  strict example: ${e}`);
  const given = cleanControls(GIVEN_NAMES);
  out.push(`  given names only (${given.sentences}): ${JSON.stringify(given.changed)}`);
  const ro = rulesOnlyControls(GIVEN_NAMES);
  out.push(`  rules only, given names (${ro.sentences}): strict changed ${ro.strict}, introductions changed ${ro.introductions}`);
  const dm = damagedOrdinary();
  out.push(`=== Damaged ordinary words: ${dm.cases} cases (${dm.beside} beside a cue) ===`);
  out.push(`  exact: strict ${dm.strictExact}, explicit ${dm.protectedExact.explicit}, introductions ${dm.protectedExact.introductions}; outputs that differ from strict: ${JSON.stringify(dm.outputsDiffer)}`);
  const costs: Record<string, FreezeCost> = {};
  for (const [label, names] of [['out-of-vocabulary names', [...GIVEN_NAMES, ...seeds.slice(0, 40)]], ['names that are also dictionary words', DICTIONARY_NAMES]] as const) {
    const fc = freezeCost([...names]);
    costs[label] = fc;
    out.push(`=== Cost of freezing, ${label}: ${fc.damagedNames} damaged names (every drop and single-bit flip, 2 templates) ===`);
    out.push(`  exact: strict ${fc.strictExact} (${pct(fc.strictExact / fc.damagedNames)}), explicit ${fc.protectedExact.explicit}, introductions ${fc.protectedExact.introductions}`);
    out.push(`  recovered by strict but frozen by protection (lost): ${JSON.stringify(fc.lost)}; gained: ${JSON.stringify(fc.gained)}`);
    out.push(`  character errors vs clean (of ${fc.chars}): ${JSON.stringify(fc.errors)}`);
    for (const e of fc.lostExamples) out.push(`  lost example: ${e}`);
  }
  const dir = fileURLToPath(new URL('../../build/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'repair-names.json', JSON.stringify({ generatedAt: new Date().toISOString(), note: 'Opt-in experiment. Corpora were used for development. lab/*.json unchanged.', corpora, cleanControls: cc, givenOnly: given, rulesOnly: ro, damagedOrdinary: dm, freezeCost: costs }, null, 2) + '\n');
  console.log(out.join('\n'));
  console.log('Wrote build/repair-names.json');
}

export { WORDS };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
