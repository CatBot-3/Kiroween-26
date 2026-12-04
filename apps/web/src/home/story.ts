// The home page's scroll story as pure functions (site-flow SF-3.4, SF-3.5). The page measures
// anchors and slots; these functions turn the measurements into one camera view per frame.
// Units: world mm (as in tty-3d layout.ts), CSS px on screen.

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
  hero: { target: [0, 38, 0], radius: 150, azimuth: 0.5, elevation: 0.62, roll: -0.13, phone: 1, handset: 0 },
  tty: { target: [0, 40, 0], radius: 206, azimuth: 0.38, elevation: 0.6, roll: 0, phone: 1, handset: 0 },
  phone: { target: [-158, 40, -5], radius: 350, azimuth: 0.3, elevation: 0.64, roll: 0, phone: 0, handset: 0 },
  cups: { target: [-155, 48, -15], radius: 345, azimuth: 0.24, elevation: 0.7, roll: 0, phone: 0, handset: 1 },
  leave: { target: [-155, 45, -10], radius: 350, azimuth: 0.3, elevation: 0.66, roll: 0, phone: 0, handset: 0 },
  project: { target: [0, 40, 0], radius: 190, azimuth: -0.55, elevation: 0.58, roll: 0.05, phone: 1, handset: 0 },
  try: { target: [0, 34, 22], radius: 136, azimuth: 0, elevation: 0.98, roll: 0, phone: 1, handset: 0 },
};

export interface Keyframe {
  pose: PoseName;
  section: SectionName;
  /** `data-anchor` value of the element whose centre crossing the middle of the viewport reaches this pose. */
  anchor: PoseName | 'project-end';
  /** `data-slot` value of the box the TTY is drawn in at this pose. */
  slot: 'hero' | 'tty' | 'project' | 'try';
}

export const KEYFRAMES: readonly Keyframe[] = [
  { pose: 'hero', section: 'hero', anchor: 'hero', slot: 'hero' },
  { pose: 'tty', section: 'tty', anchor: 'tty', slot: 'tty' },
  { pose: 'phone', section: 'tty', anchor: 'phone', slot: 'tty' },
  { pose: 'cups', section: 'tty', anchor: 'cups', slot: 'tty' },
  { pose: 'leave', section: 'why', anchor: 'leave', slot: 'tty' },
  { pose: 'project', section: 'project', anchor: 'project', slot: 'project' },
  // Held while the three cases are read; the flight to section 3 starts after them.
  { pose: 'project', section: 'project', anchor: 'project-end', slot: 'project' },
  { pose: 'try', section: 'try', anchor: 'try', slot: 'try' },
];

/** Smooth start and stop. */
export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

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

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  return {
    target: [lerp(a.target[0], b.target[0], t), lerp(a.target[1], b.target[1], t), lerp(a.target[2], b.target[2], t)],
    radius: lerp(a.radius, b.radius, t),
    azimuth: lerp(a.azimuth, b.azimuth, t),
    elevation: lerp(a.elevation, b.elevation, t),
    roll: lerp(a.roll, b.roll, t),
    phone: lerp(a.phone, b.phone, t),
    handset: lerp(a.handset, b.handset, t),
  };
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
 * A flight from one slot to another along a curve: sideways first (ease-out), then up or down
 * (smooth), so the TTY leaves centred text quickly instead of sliding through it.
 */
export function flyBox(a: Box, b: Box, t: number): Box {
  const x = 1 - (1 - Math.min(1, Math.max(0, t))) ** 2;
  const y = ease(t);
  return { x: lerp(a.x, b.x, x), y: lerp(a.y, b.y, y), w: lerp(a.w, b.w, x), h: lerp(a.h, b.h, y) };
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
