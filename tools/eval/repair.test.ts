import { describe, expect, it } from 'vitest';
import { baselineRepair } from '../../packages/medium/src/index.ts';
import { buildRepairSet } from './repair-set.ts';
import { evaluate } from './repair.ts';

describe('LB-3 repair eval (baseline)', () => {
  it('the garbled set is deterministic and covers all four kinds', () => {
    const a = buildRepairSet();
    expect(buildRepairSet()).toEqual(a);
    expect(new Set(a.map((c) => c.kind))).toEqual(new Set(['lost-shift', 'drop', 'bitflip', 'no-unshift-sender']));
  });

  it('baseline stays at or above its measured level (regression floor, not the 80% LLM target)', async () => {
    const r = await evaluate('baseline', (c) => baselineRepair(c.garbled));
    expect(r.exactRate).toBeGreaterThanOrEqual(0.66);
    expect(r.cerAfter).toBeLessThan(r.cerBefore);
    expect(r.byKind['lost-shift'].exact).toBe(r.byKind['lost-shift'].cases);
    expect(r.byKind['no-unshift-sender'].exact).toBe(r.byKind['no-unshift-sender'].cases);
  });

  it('held-out corruptions (seed 7) stay at or above their measured level', async () => {
    const r = await evaluate('baseline', (c) => baselineRepair(c.garbled), buildRepairSet(7));
    expect(r.exactRate).toBeGreaterThanOrEqual(0.55);
  });
});
