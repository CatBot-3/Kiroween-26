import { describe, expect, it } from 'vitest';
import { buildRepairSet } from './repair-set.ts';
import { comparePhysical, report } from './repair-physical.ts';

describe('LB-3 physical repair comparison', () => {
  it.each([2026, 7])('seed %i keeps the fixed cases and denominators', (seed) => {
    const set = buildRepairSet(seed);
    const r = comparePhysical(seed);
    expect(r.cases).toBe(set.length);
    expect(Object.values(r.byKind).reduce((s, k) => s + k.cases, 0)).toBe(set.length);
    expect(r.rule.exact).toBe(Object.values(r.byKind).reduce((s, k) => s + k.rule, 0));
    expect(report([r])).toContain(`${r.cases} cases`);
  });
});
