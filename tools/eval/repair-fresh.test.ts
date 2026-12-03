import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baselineRepair, contextRanker, physicalRepair } from '../../packages/medium/src/index.ts';
import { textToCodes } from '../../packages/modem/src/index.ts';
import { CLEAN, SPACED_NUMBERS, receiveChars } from './repair-set.ts';
import { FRESH_CLEAN, FRESH_CONTROLS, buildFreshSet } from './repair-fresh-set.ts';
import { compareRanker, report, sets } from './repair-ranker.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const clean = (s: string) => s.replace(/\u0007/g, 'S').replace(/\s+/g, ' ').trim();

describe('LB-3 fresh fixture is locked', () => {
  it('regenerates exactly the committed cases', () => {
    const golden = read('./repair-fresh.golden.json') as Array<{ clean: string; kind: string; garbled: string }>;
    expect(buildFreshSet().map(({ clean: c, kind, garbled }) => ({ clean: c, kind, garbled }))).toEqual(golden);
    expect(golden).toHaveLength(140);
  });

  it('the 47/41 reference and the rules still give the locked outputs', () => {
    const base = read('./repair-fresh.baseline.json');
    const set = buildFreshSet();
    expect(base.outputs).toHaveLength(set.length);
    set.forEach((c, i) => {
      expect(base.outputs[i].clean).toBe(c.clean);
      expect(clean(baselineRepair(c.garbled))).toBe(base.outputs[i].rule);
      expect(clean(physicalRepair(c.chars).text)).toBe(base.outputs[i].reference);
    });
    expect(base.rule).toBe(66);
    expect(base.reference).toBe(80);
  });

  it('shares no sentence or four-word run with the fixed corpora', () => {
    const grams = (s: string) => {
      const w = s.split(' ');
      return w.slice(0, Math.max(0, w.length - 3)).map((_, i) => w.slice(i, i + 4).join(' '));
    };
    const fixed = new Set([...CLEAN, ...SPACED_NUMBERS].flatMap(grams));
    const fixedSentences = new Set<string>([...CLEAN, ...SPACED_NUMBERS]);
    for (const s of [...FRESH_CLEAN, ...FRESH_CONTROLS]) {
      expect(fixedSentences.has(s)).toBe(false);
      for (const g of grams(s)) expect(fixed.has(g), `${s}: ${g}`).toBe(false);
    }
  });

  it('has clean controls for names, times, phone numbers, GA and SK', () => {
    const controls = buildFreshSet().filter((c) => c.kind === 'clean');
    expect(controls.length).toBe(FRESH_CONTROLS.length);
    for (const c of controls) expect(c.garbled).toBe(c.clean);
    const all = FRESH_CONTROLS.join('\n');
    expect(all).toMatch(/\d:\d\d/);
    expect(all).toMatch(/555-\d{4}/);
    expect(all).toMatch(/ GA\b/);
    expect(all).toMatch(/ SK\b/);
  });
});

describe('LB-3 contextual ranker (opt-in) against the 47/41 reference', () => {
  const results = sets().map((s) => compareRanker(s.name, s.cases));
  const [s2026, s7, fresh] = results;

  it('the fixed seeds keep 47 and 41 with no regression', () => {
    expect([s2026.reference, s7.reference]).toEqual([47, 41]);
    for (const r of [s2026, s7]) {
      expect(r.regressions).toEqual([]);
      expect(r.ranked).toBeGreaterThanOrEqual(r.reference);
      expect(r.cerRanked).toBeLessThanOrEqual(r.cerReference);
    }
  });

  it('the fresh set gains cases and loses none, and clean controls are unchanged', () => {
    expect(fresh.rule).toBe(66);
    expect(fresh.reference).toBe(80);
    expect(fresh.regressions).toEqual([]);
    expect(fresh.newlyCorrect.length).toBeGreaterThan(0);
    expect(fresh.ranked).toBe(fresh.reference + fresh.newlyCorrect.length);
    expect(fresh.byKind.clean.ranked).toBe(fresh.byKind.clean.reference);
    expect(fresh.cerRanked).toBeLessThan(fresh.cerReference);
  });

  it('a case counted as changed really differs from the reference', () => {
    for (const r of results) for (const x of [...r.newlyCorrect, ...r.changedStillWrong]) expect(x.ranked).not.toBe(x.reference);
    expect(report(results)).toContain('ranked vs reference');
  });

  it('the ranker adds no edit to any clean sentence of any set', () => {
    for (const s of [...CLEAN, ...SPACED_NUMBERS, ...FRESH_CLEAN, ...FRESH_CONTROLS]) {
      const chars = receiveChars(textToCodes(s));
      expect(clean(physicalRepair(chars, contextRanker()).text), s).toBe(clean(physicalRepair(chars).text));
    }
  });
});
