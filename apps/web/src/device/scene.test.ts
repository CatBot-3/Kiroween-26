import { describe, expect, it } from 'vitest';
import { PART_SHOTS, SHOT_ASPECT, VIEWS, fitShot } from './scene.ts';

const dist = (s: { pos: number[]; target: number[] }) => Math.hypot(...s.pos.map((p, i) => p - s.target[i]));

describe('camera shots on narrow canvases (tty-3d small screens)', () => {
  it('leave the desktop canvas, or a wider one, unchanged', () => {
    expect(fitShot(VIEWS.hero, SHOT_ASPECT)).toEqual(VIEWS.hero);
    expect(fitShot(VIEWS.front, 16 / 9)).toEqual(VIEWS.front);
    expect(dist(fitShot(VIEWS.hero, 1.6))).toBeGreaterThan(dist(VIEWS.hero));
  });

  it('move back along the line of sight so the same width stays in view', () => {
    const aspect = 339 / 300; // the 3D view on a 375 px phone
    for (const s of [...Object.values(VIEWS), ...Object.values(PART_SHOTS)]) {
      const f = fitShot(s, aspect);
      expect(f.target).toEqual(s.target);
      // Width seen = 2 d tan(fov / 2) aspect, so d * aspect must not shrink.
      expect(dist(f) * aspect).toBeCloseTo(dist(s) * SHOT_ASPECT, 6);
      // Same direction.
      const u = s.pos.map((p, i) => (p - s.target[i]) / dist(s));
      const v = f.pos.map((p, i) => (p - f.target[i]) / dist(f));
      u.forEach((x, i) => expect(v[i]).toBeCloseTo(x, 9));
    }
  });

  it('stop backing off at 2.5 times the distance', () => {
    expect(dist(fitShot(VIEWS.hero, 0.2))).toBeCloseTo(dist(VIEWS.hero) * 2.5, 6);
    expect(fitShot(VIEWS.hero, 0)).toEqual(VIEWS.hero);
  });
});
