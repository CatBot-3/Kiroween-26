export interface EvalPoint {
  snrDb: number;
  cer: number;
  errors: number;
  chars: number;
}
export interface EvalResult {
  generatedAt: string;
  gitRev: string;
  stopBits: number;
  sampleRate: number;
  seeds: number;
  conditions: Array<{ id: string; label: string; points: EvalPoint[] }>;
}

export interface Series {
  id: string;
  label: string;
  points: Array<{ x: number; y: number }>;
}

export const toSeries = (r: EvalResult): Series[] =>
  r.conditions.map((c) => ({ id: c.id, label: c.label, points: c.points.map((p) => ({ x: p.snrDb, y: p.cer * 100 })) }));

/** Round the y-axis maximum up to a readable value (percent). */
export function niceMax(maxY: number): number {
  for (const m of [1, 2, 5, 10, 25, 50, 100]) if (maxY <= m) return m;
  return 100;
}

const pct = (y: number) => `${y.toFixed(1)}%`;

/** A text summary computed from the data (LP-2.1). */
export function summarize(r: EvalResult): string {
  const s = toSeries(r);
  const xs = s.flatMap((x) => x.points.map((p) => p.x));
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const at15 = s.map((x) => ({ label: x.label, y: x.points.find((p) => p.x === 15)?.y }));
  const parts = at15.filter((a) => a.y !== undefined).map((a) => `${a.label} ${pct(a.y!)}`);
  const worst = at15.filter((a) => a.y !== undefined).sort((a, b) => b.y! - a.y!)[0];
  const zeroFrom = s
    .map((x) => {
      // Lowest SNR from which every higher point is 0%.
      const sorted = [...x.points].sort((a, b) => a.x - b.x);
      let from: number | null = null;
      for (let i = sorted.length - 1; i >= 0 && sorted[i].y === 0; i--) from = sorted[i].x;
      return { label: x.label, from };
    })
    .filter((z) => z.from !== null);
  const zeroText = zeroFrom.length ? ` ${zeroFrom.map((z) => `${z.label} reaches 0% from ${z.from} dB`).join('; ')}.` : '';

  // Where every condition loses more than half the characters (the noise floor).
  const sortedX = [...new Set(xs)].sort((a, b) => a - b);
  const failAt = sortedX.filter((x) => s.every((c) => (c.points.find((p) => p.x === x)?.y ?? 0) >= 50));
  const failText = failAt.length ? ` At ${failAt[failAt.length - 1]} dB and below, every condition loses more than half the characters.` : '';

  // Dropouts (LP-1.4): errors come from lost audio, so they barely depend on SNR.
  const drop = s.find((c) => c.id === 'dropouts');
  let dropText = '';
  if (drop) {
    const cleanFrom = Math.max(...zeroFrom.filter((z) => z.label !== drop.label).map((z) => z.from!), lo);
    const ys = drop.points.filter((p) => p.x >= cleanFrom).map((p) => p.y);
    if (ys.length)
      dropText =
        ` ${drop.label}: these errors come from lost audio, not from noise, so they barely change with SNR` +
        ` (between ${pct(Math.min(...ys))} and ${pct(Math.max(...ys))} from ${cleanFrom} to ${hi} dB).`;
  }
  return (
    `Character error rate against signal-to-noise ratio for ${s.length} channel conditions, ${lo} to ${hi} dB, ` +
    `${r.seeds} runs per point. At 15 dB: ${parts.join(', ')}.` +
    (worst ? ` The worst at 15 dB is ${worst.label} at ${pct(worst.y!)}.` : '') +
    zeroText +
    failText +
    dropText
  );
}
