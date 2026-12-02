import { describe, expect, it } from 'vitest';
import { regressions, type EvalResult } from './cer.ts';

const result = (cer15: number): EvalResult => ({
  generatedAt: '',
  gitRev: '',
  stopBits: 2,
  sampleRate: 8000,
  seeds: 1,
  reference: '',
  conditions: [{ id: 'phone', label: '', points: [{ snrDb: 15, cer: cer15, errors: 0, chars: 100 }] }],
});

describe('MC-3.3 eval regression gate', () => {
  it('passes within 0.5 percentage points and fails above', () => {
    expect(regressions(result(0.004), result(0))).toEqual([]);
    expect(regressions(result(0.006), result(0))).toHaveLength(1);
  });
});
