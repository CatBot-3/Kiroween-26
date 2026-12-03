import { describe, expect, it } from 'vitest';
import { compareRanker, sets } from './repair-ranker.ts';
import { ARMS, damagedSurvey, falsePositives, realChannel } from './repair-names-selective.ts';
import { DICTIONARY_NAMES, GIVEN_NAMES } from './repair-names.ts';

describe('LB-3 nameRecovery (opt-in, evidence-gated) against frozen and strict', () => {
  it('with the fixed fixtures (constant confidence) selective equals frozen: 48, 42, 93, clean 12/12', () => {
    const r = sets().map((s) => compareRanker(s.name, s.cases, { reference: ARMS.strict, ranked: ARMS.selective }));
    expect(r.map((x) => x.ranked)).toEqual([48, 42, 93]);
    for (const x of r) expect(x.regressions).toEqual([]);
    expect(r[2].byKind.clean.ranked).toBe(r[2].byKind.clean.cases);
  });

  it('uniform confidence: selective loses exactly what frozen loses (no evidence, no recovery)', () => {
    const t = damagedSurvey(DICTIONARY_NAMES, 'uniform');
    expect(t.exact.selective).toBe(t.exact.frozen);
    expect(t.lost.selective).toBe(t.lost.frozen);
    expect(t.lost.frozen).toBeGreaterThan(0);
  });

  it('injected true evidence (conditional diagnostic) recovers most of what frozen loses', () => {
    const t = damagedSurvey(DICTIONARY_NAMES, 'true');
    expect(t.lost.selective).toBeLessThan(t.lost.frozen / 4);
    expect(t.exact.selective).toBeGreaterThan(t.exact.frozen * 5);
  });

  it('decoy evidence on an intact char gives no recovery', () => {
    const t = damagedSurvey(DICTIONARY_NAMES, 'decoy');
    expect(t.exact.selective).toBe(t.exact.frozen);
  });

  it('false-positive injection: frozen never edits a clean name, selective sometimes does, strict more often', () => {
    const f = falsePositives(GIVEN_NAMES.slice(0, 15));
    expect(f.changed.frozen).toBe(0);
    expect(f.changed.selective).toBeGreaterThan(0);
    expect(f.changed.selective).toBeLessThan(f.changed.strict);
  });

  it('real decoder confidence: runs through the modem and channel and edits only damaged-looking names', () => {
    const r = realChannel(DICTIONARY_NAMES.slice(0, 3), [6, 12], 6);
    expect(r.trials).toBe(DICTIONARY_NAMES.slice(0, 3).length * 2 * 6);
    expect(r.intact.changed.frozen).toBe(0);
  });
});
