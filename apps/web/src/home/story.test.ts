import { describe, expect, it } from 'vitest';
import { BEATS, beatAt, cameraFor, ease, easeInOut, FLOW_PARTS, flowLit, flowProgress, flyArc, KEYFRAMES, KF, lead, mixPose, movePose, POSES, storyAt } from './story.ts';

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
    // Inside section 1 (keyframes tty, phone, cups, flow): always its last keyframe, the cups pose.
    const end = KEYFRAMES.map((k) => k.section).lastIndexOf('tty');
    expect(KEYFRAMES[end].pose).toBe('cups');
    expect(storyAt(d(-1, -0.1, 0.4, 1, 2, 3, 4), true)).toEqual({ k: end, t: 0 });
    expect(storyAt(d(-2, -1, -0.2, 0.5, 2, 3, 4), true)).toEqual({ k: end, t: 0 });
    expect(storyAt(d(0.2, 1, 2, 3, 4, 5, 6), true)).toEqual({ k: 0, t: 0 });
  });
  it('holds the cups pose through the signal flow and the leave pose through section 1b', () => {
    expect(KEYFRAMES[KF('flow')]).toMatchObject({ pose: 'cups', section: 'tty' });
    expect(KF('flow')).toBe(KF('cups') + 1);
    expect(KEYFRAMES[KF('leave-end')]).toMatchObject({ pose: 'leave', section: 'why' });
    expect(KF('leave-end')).toBe(KF('leave') + 1);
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

describe('flyArc (site-polish SP-3.3)', () => {
  const a = { x: 400, y: 0, w: 480, h: 400 };
  const b = { x: 0, y: 400, w: 640, h: 700 };
  const centre = (r: typeof a) => [r.x + r.w / 2, r.y + r.h / 2];
  it('starts and ends on its boxes', () => {
    for (const k of ['x', 'y', 'w', 'h'] as const) {
      expect(flyArc(a, b, 0)[k]).toBeCloseTo(a[k], 9);
      expect(flyArc(a, b, 1)[k]).toBeCloseTo(b[k], 9);
    }
  });
  it('moves sideways before it moves down, along an arc', () => {
    const [ax, ay] = centre(a);
    const [bx, by] = centre(b);
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const [mx, my] = centre(flyArc(a, b, t));
      expect((mx - ax) / (bx - ax)).toBeGreaterThan((my - ay) / (by - ay));
    }
  });
  it('carries a sideways flight over in a low hump and lands on its box', () => {
    const left = { x: 0, y: 100, w: 500, h: 600 };
    const right = { x: 700, y: 100, w: 500, h: 600 };
    const mid = flyArc(left, right, 0.5);
    expect(mid.y).toBeLessThan(left.y);
    expect(left.y - mid.y).toBeLessThan(0.1 * 700);
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(flyArc(left, right, 1)[k]).toBeCloseTo(right[k], 9);
  });
  it('never overshoots or goes back: every coordinate is monotonic', () => {
    let last = flyArc(a, b, 0);
    for (let i = 1; i <= 50; i++) {
      const m = flyArc(a, b, i / 50);
      const [lx, ly] = centre(last);
      const [mx, my] = centre(m);
      expect(mx).toBeLessThanOrEqual(lx + 1e-9);
      expect(my).toBeGreaterThanOrEqual(ly - 1e-9);
      expect(m.w).toBeGreaterThanOrEqual(last.w - 1e-9);
      last = m;
    }
  });
});

describe('easing and rotation lead', () => {
  it('easeInOut starts and lands slowly and stays within 0..1', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.05)).toBeLessThan(0.05);
    expect(1 - easeInOut(0.95)).toBeLessThan(0.05);
    for (let i = 0; i <= 40; i++) {
      const e = easeInOut(i / 40);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
    }
  });
  it('rotation leads translation and arrives first', () => {
    for (const t of [0.2, 0.5, 0.8]) expect(lead(t)).toBeGreaterThan(easeInOut(t));
    expect(lead(0.9)).toBe(1);
    const m = movePose(POSES.project, POSES.try, 0.5);
    const rot = (m.azimuth - POSES.project.azimuth) / (POSES.try.azimuth - POSES.project.azimuth);
    const pos = (m.target[2] - POSES.project.target[2]) / (POSES.try.target[2] - POSES.project.target[2]);
    expect(rot).toBeGreaterThan(pos);
  });
});

describe('beats (site-polish SP-3.2, SP-3.4)', () => {
  it('one beat at a time, in story order, each entering after the TTY has landed', () => {
    const order = (Object.values(BEATS) as (readonly [number, number])[]).flat();
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThanOrEqual(order[i - 1]);
    expect(beatAt(KF('tty'))).toBe('intro');
    expect(beatAt(KF('cups'))).toBe('intro');
    expect(beatAt(KF('flow'))).toBe('flow');
    expect(beatAt(KF('leave'))).toBe('why');
    expect(beatAt(KF('project'))).toBe('project');
  });
  it('no text while the TTY flies or the handset moves', () => {
    expect(beatAt(KF('hero') + 0.5)).toBeNull();
    expect(beatAt(KF('flow') + 0.5)).toBeNull();
    expect(beatAt(KF('leave-end') + 0.5)).toBeNull();
    expect(beatAt(KF('project-end') + 0.5)).toBeNull();
  });
  it('the signal-flow beat runs from 0 to 1 by the flow hold', () => {
    expect(flowProgress(BEATS.flow[0])).toBe(0);
    expect(flowProgress(KF('flow'))).toBe(1);
    expect(flowProgress(KF('cups'))).toBe(0);
  });
  it('lights the five nodes one at a time, in order, all five before the hold (SP-4.2)', () => {
    const [from, to] = BEATS.flow;
    expect(flowLit(from - 0.01)).toBe(0);
    expect(flowLit(from)).toBe(1);
    expect(flowLit(KF('flow'))).toBe(5);
    expect(flowLit(to + 0.5)).toBe(5);
    const seen: number[] = [];
    for (let i = 0; i <= 200; i++) {
      const n = flowLit(from + ((to - from) * i) / 200);
      if (n !== seen[seen.length - 1]) seen.push(n);
    }
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });
  it('lights the matching 3D part: keys for Text, the left cup for Cups and handset', () => {
    expect(FLOW_PARTS[1]).toEqual(['keys']);
    expect(FLOW_PARTS[4]).toContain('cupLeft');
    expect(FLOW_PARTS[0]).toEqual([]);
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
