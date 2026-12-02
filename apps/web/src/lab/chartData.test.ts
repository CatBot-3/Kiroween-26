import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { niceMax, summarize, toSeries, type EvalResult } from './chartData.ts';

const data = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../lab/cer.json', import.meta.url)), 'utf8')) as EvalResult;

describe('LP-1/LP-2 chart data from lab/cer.json', () => {
  it('one series per condition, values in percent from the file', () => {
    const s = toSeries(data);
    expect(s.map((x) => x.id)).toEqual(data.conditions.map((c) => c.id));
    expect(s[0].points[0].y).toBeCloseTo(data.conditions[0].points[0].cer * 100);
  });

  it('summary names every condition and its 15 dB value from the data', () => {
    const text = summarize(data);
    for (const c of data.conditions) {
      expect(text).toContain(c.label);
      const p = c.points.find((x) => x.snrDb === 15)!;
      expect(text).toContain(`${c.label} ${(p.cer * 100).toFixed(1)}%`);
    }
  });

  it('rounds the axis maximum up', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7.4)).toBe(10);
    expect(niceMax(26)).toBe(50);
  });
});
