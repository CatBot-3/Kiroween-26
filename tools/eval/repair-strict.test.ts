import { describe, expect, it } from 'vitest';
import { contextRanker } from '../../packages/medium/src/index.ts';
import { compareRanker, sets } from './repair-ranker.ts';
import { surveyNames, syntheticNames } from './repair-strict.ts';

const arms = () => ({ reference: contextRanker(), ranked: { ...contextRanker(), strictShift: true } });

describe('LB-3 strictShift (opt-in) against the ranked repairer', () => {
  const [s2026, s7, fresh] = sets().map((s) => compareRanker(s.name, s.cases, arms()));

  it('ranked arm is the locked ranker output (47, 41, 85)', () => {
    expect([s2026.reference, s7.reference, fresh.reference]).toEqual([47, 41, 85]);
  });
  it('no exact regression on any corpus, fixed seeds do not move', () => {
    for (const r of [s2026, s7, fresh]) expect(r.regressions).toEqual([]);
    expect([s2026.ranked, s7.ranked]).toEqual([47, 41]);
  });
  it('fresh set does not get worse and clean controls stay exact', () => {
    expect(fresh.ranked).toBeGreaterThanOrEqual(85);
    expect(fresh.byKind.clean.ranked).toBeGreaterThanOrEqual(fresh.byKind.clean.reference);
    expect(fresh.byKind.clean.ranked).toBe(fresh.byKind.clean.cases);
  });
  it('unseen synthetic names never become digits under strictShift', () => {
    expect(syntheticNames()).toHaveLength(300);
    const s = surveyNames();
    expect(s.digitsStrict).toBe(0);
    expect(s.digitsDefault).toBeGreaterThan(0);
  });
});
