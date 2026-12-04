import { describe, expect, it } from 'vitest';
import { cameraFor, ease, flyBox, KEYFRAMES, mixPose, POSES, storyAt } from './story.ts';

describe('storyAt (site-flow SF-3.4, SF-3.5)', () => {
  const d = (...xs: number[]) => xs;
  it('holds the first pose before the first anchor reaches the middle', () => {
    expect(storyAt(d(0.3, 1.2, 2, 3, 4, 5, 6), false)).toEqual({ k: 0, t: 0 });
  });
  it('interpolates between the anchor last passed and the next', () => {
    const r = storyAt(d(-1.5, -0.25, 0.75, 2, 3, 4, 5), false);
    expect(r.k).toBe(1);
    expect(r.t).toBeCloseTo(0.25);
  });
  it('holds the last pose after the last anchor', () => {
    expect(storyAt(d(-9, -8, -7, -6, -5, -4, -3, -0.5), false)).toEqual({ k: 7, t: 0 });
  });
  it('with reduced motion shows the end state of the current section, with no progress', () => {
    // Inside section 1 (keyframes tty, phone, cups): always its end, cups.
    const cups = KEYFRAMES.findIndex((k) => k.pose === 'cups');
    expect(storyAt(d(-1, -0.1, 0.4, 1, 2, 3, 4), true)).toEqual({ k: cups, t: 0 });
    expect(storyAt(d(-2, -1, -0.2, 0.5, 2, 3, 4), true)).toEqual({ k: cups, t: 0 });
    expect(storyAt(d(0.2, 1, 2, 3, 4, 5, 6), true)).toEqual({ k: 0, t: 0 });
  });
  it('holds the project pose while the cases are read', () => {
    const a = KEYFRAMES.findIndex((k) => k.anchor === 'project');
    const b = KEYFRAMES.findIndex((k) => k.anchor === 'project-end');
    expect(b).toBe(a + 1);
    expect(KEYFRAMES[b].pose).toBe('project');
    expect(KEYFRAMES[b].slot).toBe(KEYFRAMES[a].slot);
  });
  it('every section ends on its own pose', () => {
    const ends = new Map<string, string>();
    for (const k of KEYFRAMES) ends.set(k.section, k.pose);
    expect(Object.fromEntries(ends)).toEqual({ hero: 'hero', tty: 'cups', why: 'leave', project: 'project', try: 'try' });
  });
});

describe('poses', () => {
  it('mixPose starts and ends on its poses', () => {
    expect(mixPose(POSES.tty, POSES.cups, 0)).toEqual(POSES.tty);
    expect(mixPose(POSES.tty, POSES.cups, 1)).toEqual(POSES.cups);
  });
  it('the handset is only in the cups while the telephone is on the desk', () => {
    for (const p of Object.values(POSES)) if (p.handset > 0) expect(p.phone).toBe(0);
    // Between neighbours the telephone and the handset never move at the same time.
    for (let i = 1; i < KEYFRAMES.length; i++) {
      const a = POSES[KEYFRAMES[i - 1].pose];
      const b = POSES[KEYFRAMES[i].pose];
      expect(a.phone !== b.phone && a.handset !== b.handset).toBe(false);
    }
  });
  it('ease is monotonic from 0 to 1', () => {
    let last = -1;
    for (let i = 0; i <= 20; i++) {
      const e = ease(i / 20);
      expect(e).toBeGreaterThanOrEqual(last);
      last = e;
    }
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
  });
});

describe('flyBox', () => {
  it('starts and ends on its boxes and moves sideways before it moves down', () => {
    const a = { x: 400, y: 0, w: 480, h: 400 };
    const b = { x: 0, y: 400, w: 640, h: 700 };
    expect(flyBox(a, b, 0)).toEqual(a);
    expect(flyBox(a, b, 1)).toEqual(b);
    const m = flyBox(a, b, 0.3);
    expect((a.x - m.x) / (a.x - b.x)).toBeGreaterThan((m.y - a.y) / (b.y - a.y));
  });
});

describe('cameraFor', () => {
  it('centres the target on the box', () => {
    const v = cameraFor(POSES.tty, { x: 0, y: 100, w: 640, h: 600 }, 1280, 800);
    expect(v.shiftX).toBeCloseTo(-0.25);
    expect(v.shiftY).toBeCloseTo(0.0);
  });
  it('moves back for a smaller box and for a larger radius', () => {
    const dist = (r: number, h: number) => {
      const v = cameraFor({ ...POSES.tty, radius: r }, { x: 0, y: 0, w: 1280, h }, 1280, 800);
      return Math.hypot(v.pos[0] - v.target[0], v.pos[1] - v.target[1], v.pos[2] - v.target[2]);
    };
    expect(dist(170, 400)).toBeGreaterThan(dist(170, 800));
    expect(dist(300, 800)).toBeGreaterThan(dist(170, 800));
    // The radius fills the box height: distance = r / (tan(15 deg) * fill).
    expect(dist(170, 800)).toBeCloseTo(170 / Math.tan((15 * Math.PI) / 180), 3);
  });
  it('a narrow box is limited by its width', () => {
    const tall = cameraFor(POSES.tty, { x: 0, y: 0, w: 300, h: 800 }, 1280, 800);
    const wide = cameraFor(POSES.tty, { x: 0, y: 0, w: 1280, h: 800 }, 1280, 800);
    const d = (v: typeof tall) => Math.hypot(v.pos[0] - v.target[0], v.pos[1] - v.target[1], v.pos[2] - v.target[2]);
    expect(d(tall)).toBeGreaterThan(d(wide));
  });
});
