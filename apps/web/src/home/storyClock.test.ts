import { describe, expect, it } from 'vitest';
import { damp, MAX_GAP, TAU } from './storyClock.ts';

describe('damp (site-polish SP-3.1)', () => {
  it('moves part of the way and never past the target', () => {
    let p = 0;
    for (let i = 0; i < 200; i++) {
      const next = damp(p, 1, 1 / 60);
      expect(next).toBeGreaterThan(p);
      expect(next).toBeLessThanOrEqual(1);
      p = next;
    }
    expect(p).toBeCloseTo(1, 6);
    // Downward too.
    expect(damp(1, 0.5, 1 / 60)).toBeGreaterThan(0.5);
    expect(damp(1, 0.5, 1 / 60)).toBeLessThan(1);
  });

  it('does not depend on the frame rate', () => {
    // 0.3 s of frames at each rate.
    const run = (fps: number) => {
      let p = 0;
      for (let i = 0; i < Math.round(fps * 0.3); i++) p = damp(p, 1, 1 / fps);
      return p;
    };
    expect(run(30)).toBeCloseTo(run(120), 6);
    expect(run(60)).toBeCloseTo(1 - Math.exp(-0.3 / TAU), 6);
  });

  it('closes a wide gap at once to the cap, so an anchor jump does not replay the story', () => {
    expect(damp(0, 7, 0)).toBe(7 - MAX_GAP);
    expect(damp(9, 2, 0)).toBe(2 + MAX_GAP);
    expect(damp(3, 3.5, 0)).toBe(3);
  });

  it('a stepped wheel gives a smooth path: no frame moves more than a fraction of a step', () => {
    let p = 0;
    let target = 0;
    let biggest = 0;
    for (let f = 0; f < 120; f++) {
      if (f % 12 === 0) target += 0.2; // a wheel notch every 200 ms
      const next = damp(p, target, 1 / 60);
      biggest = Math.max(biggest, next - p);
      p = next;
    }
    // Without damping one frame would move a whole notch (0.2).
    expect(biggest).toBeLessThan(0.2 * 0.2);
  });
});
