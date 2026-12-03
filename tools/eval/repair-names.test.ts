import { describe, expect, it } from 'vitest';
import { compareRanker, sets } from './repair-ranker.ts';
import { cleanControls, damagedOrdinary, DICTIONARY_NAMES, freezeCost, GIVEN_NAMES, protectedArm, referenceArm, rulesOnlyControls } from './repair-names.ts';
import { syntheticNames } from './repair-strict.ts';

describe('LB-3 protectNames (opt-in) against the strict output', () => {
  const run = (level: 'explicit' | 'introductions') => sets().map((s) => compareRanker(s.name, s.cases, { reference: referenceArm(), ranked: protectedArm(level) }));
  const explicit = run('explicit');
  const intro = run('introductions');

  it('the strict reference output is the locked 47, 41, 93', () => {
    expect(intro.map((r) => r.reference)).toEqual([47, 41, 93]);
  });
  it('no exact regression on any corpus, at either level', () => {
    for (const r of [...explicit, ...intro]) expect(r.regressions).toEqual([]);
  });
  it('the explicit level only moves character errors, not exact counts', () => {
    expect(explicit.map((r) => r.ranked)).toEqual([47, 41, 93]);
    for (const r of explicit) expect(r.cerRanked).toBeLessThanOrEqual(r.cerReference);
  });
  it('the introductions level gains on the development corpora (not held out)', () => {
    expect(intro.map((r) => r.ranked)).toEqual([48, 42, 93]);
    for (const r of intro) expect(r.cerRanked).toBeLessThanOrEqual(r.cerReference);
    expect(intro[2].byKind.clean.ranked).toBe(intro[2].byKind.clean.cases);
  });
  it('generated clean controls: protection leaves them exact, the existing repair does not', () => {
    const names = [...GIVEN_NAMES, ...syntheticNames(60, 31337)];
    const c = cleanControls(names);
    expect(c.changed.strict).toBeGreaterThan(0);
    expect(c.changed.introductions).toBe(0);
    expect(c.changed['explicit (explicit-cue templates only)']).toBe(0);
    const r = rulesOnlyControls(GIVEN_NAMES);
    expect(r.introductions).toBe(0);
    expect(r.strict).toBeGreaterThan(0);
  });
  it('damaged ordinary words outside and beside a name context are repaired exactly as before', () => {
    const d = damagedOrdinary();
    expect(d.outputsDiffer).toEqual({ explicit: 0, introductions: 0 });
    expect(d.protectedExact.introductions).toBe(d.strictExact);
  });
  it('freezing cost is documented: none for out-of-vocabulary names, real for names that are words', () => {
    const oov = freezeCost(GIVEN_NAMES.slice(0, 12), ['DR X IS HERE GA']);
    expect(oov.lost).toEqual({ explicit: 0, introductions: 0 });
    expect(oov.errors.explicit).toBeLessThanOrEqual(oov.errors.strict);
    const dict = freezeCost(DICTIONARY_NAMES);
    expect(dict.lost.explicit).toBeGreaterThan(0);
    expect(dict.errors.explicit).toBeGreaterThan(dict.errors.strict);
  });
});
