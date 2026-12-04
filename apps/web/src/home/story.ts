// The home page's scroll story as pure functions (site-flow SF-3.4, SF-3.5). The page measures
// anchors and slots; these functions turn the measurements into one camera view per frame.
// Units: world mm (as in tty-3d layout.ts), CSS px on screen.
import type { StageHighlight } from '../device/scene.ts';

export type PoseName = 'hero' | 'tty' | 'phone' | 'cups' | 'leave' | 'project' | 'try';
export type SectionName = 'hero' | 'tty' | 'why' | 'project' | 'try';

export interface Pose {
  /** World point drawn at the centre of the slot. */
  target: [number, number, number];
  /** Radius around the target that must fit in the slot (mm). */
  radius: number;
  /** Camera turn around the target: 0 in front of the TTY (+z), positive to its right (+x). */
  azimuth: number;
  /** Camera height angle above the desk. */
  elevation: number;
  /** Camera roll (the hero's tilt). */
  roll: number;
  /** 0: the telephone on the desk; 1: off stage. */
  phone: number;
  /** 0: the handset on the telephone; 1: in the TTY's cups. */
  handset: number;
}

export const POSES: Record<PoseName, Pose> = {
  // Tilted 10 degrees, large, over the lower third of the title (site-polish SP-4.1).
  hero: { target: [0, 38, 0], radius: 118, azimuth: 0.5, elevation: 0.62, roll: -0.175, phone: 1, handset: 0 },
  tty: { target: [0, 40, 0], radius: 206, azimuth: 0.38, elevation: 0.6, roll: 0, phone: 1, handset: 0 },
  phone: { target: [-158, 40, -5], radius: 350, azimuth: 0.3, elevation: 0.64, roll: 0, phone: 0, handset: 0 },
  cups: { target: [-155, 48, -15], radius: 345, azimuth: 0.24, elevation: 0.7, roll: 0, phone: 0, handset: 1 },
  leave: { target: [-155, 45, -10], radius: 350, azimuth: 0.3, elevation: 0.66, roll: 0, phone: 0, handset: 0 },
  project: { target: [0, 40, 0], radius: 190, azimuth: -0.55, elevation: 0.58, roll: 0.05, phone: 1, handset: 0 },
  try: { target: [0, 34, 22], radius: 136, azimuth: 0, elevation: 0.98, roll: 0, phone: 1, handset: 0 },
};

export type AnchorName = PoseName | 'flow' | 'leave-end' | 'project-end';

export interface Keyframe {
  pose: PoseName;
  section: SectionName;
  /** `data-anchor` value of the element whose centre crossing the middle of the viewport reaches this pose. */
  anchor: AnchorName;
  /** `data-slot` value of the box the TTY is drawn in at this pose. */
  slot: 'hero' | 'tty' | 'project' | 'try';
}

export const KEYFRAMES: readonly Keyframe[] = [
  { pose: 'hero', section: 'hero', anchor: 'hero', slot: 'hero' },
  { pose: 'tty', section: 'tty', anchor: 'tty', slot: 'tty' },
  { pose: 'phone', section: 'tty', anchor: 'phone', slot: 'tty' },
  { pose: 'cups', section: 'tty', anchor: 'cups', slot: 'tty' },
  // Held while the signal-flow diagram is read (site-polish SP-4.2).
  { pose: 'cups', section: 'tty', anchor: 'flow', slot: 'tty' },
  { pose: 'leave', section: 'why', anchor: 'leave', slot: 'tty' },
  // Held while "Why it still matters" is read; the flight to section 2 starts after it.
  { pose: 'leave', section: 'why', anchor: 'leave-end', slot: 'tty' },
  { pose: 'project', section: 'project', anchor: 'project', slot: 'project' },
  // Held while the three cases are read; the flight to section 3 starts after them.
  { pose: 'project', section: 'project', anchor: 'project-end', slot: 'project' },
  { pose: 'try', section: 'try', anchor: 'try', slot: 'try' },
];

/** Index of the keyframe reached at an anchor. */
export const KF = (anchor: AnchorName): number => KEYFRAMES.findIndex((k) => k.anchor === anchor);

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Smooth start and stop. */
export function ease(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** Ease in and out (cubic): slow start, slow landing, no overshoot (SP-3.3). */
export function easeInOut(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Rotation leads translation: it reaches each value a fraction `by` of the move earlier (SP-3.3). */
export function lead(t: number, by = 0.12): number {
  return easeInOut(clamp01(t) / (1 - by));
}

/**
 * The story's beats on wide screens (SP-3.2): the text shown in a pinned frame, as ranges of the
 * story position (keyframe index plus progress). A beat enters once the TTY has landed and leaves
 * before the next motion starts; between two beats the TTY moves alone (SP-3.4).
 */
export type BeatName = 'intro' | 'flow' | 'why' | 'project';
export const BEATS: Readonly<Record<BeatName, readonly [number, number]>> = {
  intro: [KF('tty') - 0.03, KF('cups') + 0.3],
  flow: [KF('cups') + 0.3, KF('flow') + 0.04],
  why: [KF('leave') - 0.03, KF('leave-end')],
  project: [KF('project') - 0.03, KF('project-end')],
};

export function beatAt(pos: number): BeatName | null {
  for (const [name, [from, to]] of Object.entries(BEATS) as [BeatName, readonly [number, number]][]) {
    if (pos >= from && pos < to) return name;
  }
  return null;
}

/** Progress through the signal-flow beat, 0 when it enters and 1 at the `flow` hold (SP-4.2). */
export function flowProgress(pos: number): number {
  const [from] = BEATS.flow;
  return clamp01((pos - from) / (KF('flow') - from));
}

/**
 * How many of the diagram's five nodes are lit (SP-4.2): node 1 when the beat enters, one more
 * every fifth of the way, all five by 85% of it; none before the beat and all after it.
 */
export function flowLit(pos: number): number {
  const [from, to] = BEATS.flow;
  if (pos < from) return 0;
  if (pos >= to) return 5;
  return Math.min(5, 1 + Math.floor((Math.min(flowProgress(pos), 0.85) / 0.85) * 4 + 1e-9));
}

/** The 3D parts lit with each newest node: keys for Text and Baudot, the left cup for Tones and Cups, the handset for the line. */
export const FLOW_PARTS: Readonly<Record<number, readonly StageHighlight[]>> = {
  0: [],
  1: ['keys'],
  2: ['keys'],
  3: ['cupLeft'],
  4: ['cupLeft', 'handset'],
  5: ['handset'],
};

/**
 * Where the story is. `d[i]` is keyframe i's anchor centre minus the viewport centre, in viewport
 * heights (negative once the anchor has passed the middle). Returns the keyframe last passed and
 * the progress toward the next one. With reduced motion there is no progress: each section shows
 * its end state, so the keyframe is the last one of its section.
 */
export function storyAt(d: readonly number[], reducedMotion: boolean, frames: readonly Keyframe[] = KEYFRAMES): { k: number; t: number } {
  let k = 0;
  for (let i = 0; i < d.length; i++) if (d[i] <= 0) k = i;
  if (reducedMotion) {
    let end = k;
    while (end + 1 < frames.length && frames[end + 1].section === frames[k].section) end++;
    return { k: end, t: 0 };
  }
  if (k >= d.length - 1 || d[k] > 0) return { k, t: 0 };
  const span = d[k + 1] - d[k];
  const t = span > 1e-6 ? -d[k] / span : 1;
  return { k, t: Math.min(1, Math.max(0, t)) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** `t` moves the position fields; `r` (default `t`) moves the rotation fields. */
export function mixPose(a: Pose, b: Pose, t: number, r = t): Pose {
  return {
    target: [lerp(a.target[0], b.target[0], t), lerp(a.target[1], b.target[1], t), lerp(a.target[2], b.target[2], t)],
    radius: lerp(a.radius, b.radius, t),
    azimuth: lerp(a.azimuth, b.azimuth, r),
    elevation: lerp(a.elevation, b.elevation, r),
    roll: lerp(a.roll, b.roll, r),
    phone: lerp(a.phone, b.phone, t),
    handset: lerp(a.handset, b.handset, t),
  };
}

/** One step of a move: ease-in-out for position, a slight lead for rotation (SP-3.3). */
export function movePose(a: Pose, b: Pose, t: number): Pose {
  return mixPose(a, b, easeInOut(t), lead(t));
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function mixBox(a: Box, b: Box, t: number): Box {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) };
}

/**
 * A flight from one slot to another along an arc (SP-3.3): the box centre follows a quadratic
 * Bezier whose control point is the outer corner (level with the start, above the end), so the
 * TTY moves sideways first and then down or up, never back. The whole path runs on ease-in-out
 * and the size follows the same eased value, so it lands without overshoot.
 */
export function flyArc(a: Box, b: Box, t: number): Box {
  const e = easeInOut(t);
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  const bx = b.x + b.w / 2;
  const by = b.y + b.h / 2;
  const u = 1 - e;
  // Control point (bx, ay): x = ax + (bx - ax)(1 - u^2), y = ay + (by - ay) e^2.
  const cx = u * u * ax + 2 * u * e * bx + e * e * bx;
  // A flight that is mostly sideways would be a straight line: it is carried over in a low hump.
  const dx = Math.abs(bx - ax);
  const lift = 0.08 * dx * Math.max(0, 1 - Math.abs(by - ay) / (0.5 * dx || 1));
  const cy = u * u * ay + 2 * u * e * ay + e * e * by - lift * 4 * e * u;
  const w = lerp(a.w, b.w, e);
  const h = lerp(a.h, b.h, e);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

export interface CameraView {
  pos: [number, number, number];
  target: [number, number, number];
  roll: number;
  shiftX: number;
  shiftY: number;
}

/**
 * The camera that draws a pose inside a box of a `width` x `height` canvas: far enough back that
 * the pose's radius fits the box both ways (vertical field of view `fovDeg`), and shifted so the
 * target lands on the box centre.
 */
export function cameraFor(p: Pose, box: Box, width: number, height: number, fovDeg = 30): CameraView {
  const tan = Math.tan(((fovDeg / 2) * Math.PI) / 180);
  const aspect = width / Math.max(1, height);
  const fillH = Math.max(0.05, box.h / Math.max(1, height));
  const fillW = Math.max(0.05, box.w / Math.max(1, width));
  const dist = p.radius / (tan * Math.min(fillH, fillW * aspect));
  const ce = Math.cos(p.elevation);
  const [tx, ty, tz] = p.target;
  return {
    pos: [tx + dist * Math.sin(p.azimuth) * ce, ty + dist * Math.sin(p.elevation), tz + dist * Math.cos(p.azimuth) * ce],
    target: [tx, ty, tz],
    roll: p.roll,
    shiftX: (box.x + box.w / 2) / Math.max(1, width) - 0.5,
    shiftY: (box.y + box.h / 2) / Math.max(1, height) - 0.5,
  };
}
