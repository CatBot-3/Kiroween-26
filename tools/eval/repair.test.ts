import { describe, expect, it } from 'vitest';
import { baselineRepair } from '../../packages/medium/src/index.ts';
import { buildRepairSet } from './repair-set.ts';
import { evaluate, evaluateProvider } from './repair.ts';
import type { RepairCase } from './repair-set.ts';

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

describe('LB-3 provider attribution', () => {
  const cases: RepairCase[] = [{ clean: 'HELLO GA', garbled: 'HELLO GA', kind: 'drop' }];

  it.each([
    { label: 'labelled repair', chunks: ['REPAIRED: HELLO GA\n'], fail: false, expected: 'provider' },
    { label: 'missing label', chunks: ['HELLO GA'], fail: false, expected: 'fallback' },
    { label: 'empty repair', chunks: ['REPAIRED: \n'], fail: false, expected: 'fallback' },
    { label: 'provider failure', chunks: [], fail: true, expected: 'error' },
    { label: 'failure after a repair', chunks: ['REPAIRED: HELLO GA\n'], fail: true, expected: 'error' },
  ] as const)('$label', async ({ chunks, fail, expected }) => {
    const provider = {
      name: 'fixture',
      async *stream() {
        yield* chunks;
        if (fail) throw new Error('test failure');
      },
    };
    const run = await evaluateProvider({ provider, maxTokens: 160, timeoutMs: 1000 }, provider.name, cases);
    expect(run.cases).toBe(1);
    expect(run.outcomes).toEqual({ provider: 0, fallback: 0, error: 0, [expected]: 1 });
    expect(run.exact).toBe(expected === 'provider' ? 1 : 0);
  });
});
