import { describe, expect, it } from 'vitest';
import { PART_SHOTS, SHOT_ASPECT, VIEWS, fitShot, interpolateShot } from './scene.ts';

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

  it('camera moves start and end on their shots', () => {
    const a = interpolateShot(VIEWS.front, VIEWS.back, 0);
    const b = interpolateShot(VIEWS.front, VIEWS.back, 1);
    a.pos.forEach((x, i) => expect(x).toBeCloseTo(VIEWS.front.pos[i], 6));
    b.pos.forEach((x, i) => expect(x).toBeCloseTo(VIEWS.back.pos[i], 6));
  });

  it('camera moves go around the model, never closer than the nearer end', () => {
    const shots = [...Object.values(VIEWS), ...Object.values(PART_SHOTS)];
    for (const from of shots) {
      for (const to of shots) {
        const near = Math.min(dist(from), dist(to));
        for (let i = 1; i < 20; i++) expect(dist(interpolateShot(from, to, i / 20))).toBeGreaterThanOrEqual(near - 1e-6);
      }
    }
    // A straight line from the front to the back would pass through the TTY.
    const mid = interpolateShot(VIEWS.front, VIEWS.back, 0.5);
    expect(Math.hypot(mid.pos[0], mid.pos[2])).toBeGreaterThan(300);
  });

  it('stop backing off at 2.5 times the distance', () => {
    expect(dist(fitShot(VIEWS.hero, 0.2))).toBeCloseTo(dist(VIEWS.hero) * 2.5, 6);
    expect(fitShot(VIEWS.hero, 0)).toEqual(VIEWS.hero);
  });
});
