// Reference layout of a 1990s US desk TTY with printer and acoustic cups (tty-3d T3-1).
// Source: published specifications in a Superprint 4425 user guide (2002): 254 x 241 x 76 mm,
// 50 keys in 5 rows, 20-character VFD with 6 mm characters, 58 mm thermal paper at 24 columns,
// acoustic cups at the back with the handset cord on the left. Key row offsets are measured
// from the guide's top-view drawing. Units: millimetres; desk at y = 0; +z toward the user.

export const BODY = {
  width: 254,
  depth: 241,
  /** Height to the top of the cup rims (the reference's 3 in). */
  height: 76,
  halfW: 127,
  frontZ: 120.5,
  backZ: -120.5,
  feetH: 4,
  /** Dark base tray, y feetH..trayTop. */
  trayTop: 14,
  rearDeckY: 50,
} as const;

/** Keyboard plate: slopes up toward the back at 5.4 degrees. */
export const PLATE = {
  /** y of the plate at z = 112.5 (front edge of the key area). */
  y0: 24,
  z0: 112.5,
  slope: 0.0945,
  /** Height of the walls (front lip, label strip, side rails) above the plate. */
  wall: 6,
} as const;
export const plateY = (z: number) => PLATE.y0 + (PLATE.z0 - z) * PLATE.slope;
export const PLATE_ANGLE = Math.atan(PLATE.slope);

/** Profile of the body in the (z, y) plane, front-bottom first, with corner radii. */
export const BODY_PROFILE: readonly { z: number; y: number; r: number }[] = [
  { z: 120.5, y: BODY.trayTop - 1, r: 0 },
  { z: 120.5, y: plateY(120.5) + PLATE.wall, r: 3 },
  { z: 113.0, y: plateY(113.0) + PLATE.wall, r: 0.8 },
  { z: 113.0, y: plateY(113.0), r: 0.4 },
  { z: 17.0, y: plateY(17.0), r: 0.4 },
  { z: 17.0, y: plateY(17.0) + PLATE.wall, r: 0.8 },
  { z: 11.0, y: plateY(11.0) + PLATE.wall, r: 1.5 },
  { z: -14.0, y: BODY.rearDeckY, r: 4 },
  { z: -120.5, y: BODY.rearDeckY, r: 6 },
  { z: -120.5, y: BODY.trayTop - 1, r: 0 },
];

/** Highest solid point of the body (not keys, cups or printer) at depth z, for clearance checks. */
export function bodyTopY(z: number): number {
  if (z > BODY.frontZ || z < BODY.backZ) return -Infinity;
  let top: number = BODY.trayTop;
  const p = BODY_PROFILE;
  for (let i = 1; i < p.length - 2; i++) {
    const a = p[i];
    const b = p[i + 1];
    const lo = Math.min(a.z, b.z);
    const hi = Math.max(a.z, b.z);
    if (z < lo || z > hi) continue;
    const y = a.z === b.z ? Math.max(a.y, b.y) : a.y + ((z - a.z) / (b.z - a.z)) * (b.y - a.y);
    top = Math.max(top, y);
  }
  // The side rails and walls around the keys are plate + wall; treat the key area as walled for clearance.
  if (z <= 113 && z >= 17) top = Math.max(top, plateY(z) + PLATE.wall);
  return top;
}

/** Display panel: the inclined face between the label strip and the rear deck. */
export const PANEL = {
  front: { z: 11.0, y: plateY(11.0) + PLATE.wall },
  back: { z: -14.0, y: BODY.rearDeckY },
} as const;
export const PANEL_ANGLE = Math.atan2(PANEL.back.y - PANEL.front.y, PANEL.front.z - PANEL.back.z);
export const PANEL_CENTER = {
  z: (PANEL.front.z + PANEL.back.z) / 2,
  y: (PANEL.front.y + PANEL.back.y) / 2,
};
export const PANEL_LENGTH = Math.hypot(PANEL.front.z - PANEL.back.z, PANEL.back.y - PANEL.front.y);

/** Positions on the panel face, in panel coordinates: x across, v down the slope toward the user (mm). */
export const PANEL_PARTS = {
  bezel: { x: 0, v: 0, w: 226, h: 20 },
  ringFlasher: { x: -96, v: -3.2, w: 18, h: 7.5 },
  signalLight: { x: -80, v: -4.2, r: 1.8 },
  powerLight: { x: -80, v: 4.2, r: 1.8 },
  vfdWindow: { x: 8, v: 0, w: 133, h: 12.7 },
  rocker: { x: 101, v: 0, w: 11, h: 14 },
} as const;

/** 20 characters, 5x7 dots, 6 mm high (reference spec). */
export const VFD = { chars: 20, dotPitch: 6 / 7, cellDots: 6 } as const;

/** Keyboard: standard 19.05 mm pitch, 5 rows. Row offsets (in key units) from the reference drawing. */
export const KEY = {
  pitch: 19.05,
  /** Keycap footprint at its base and its top face. */
  base: 18.0,
  top: 14.0,
  height: 8,
  travel: 3,
  /** Thin dark key bed on the plate. */
  bedTop: 0.4,
} as const;
export const KEY_BOTTOM = KEY.bedTop + KEY.travel;
/** Key travel times (s): down fast, up slower (site-polish SP-3.6). The click and the display come at the bottom. */
export const KEY_DOWN = 0.04;
export const KEY_UP = 0.09;

/** Keyboard frame origin (centre of row 3) on the plate; the frame is rotated by PLATE_ANGLE. */
export const KB_ORIGIN = { z: 65, y: plateY(65) } as const;
/** Inner edges of the key well in keyboard-frame coordinates (x, along-slope z). */
export const KB_WELL = { halfW: 119, back: -47.6, front: 47.6 } as const;

export type KeyKind = 'char' | 'mod' | 'space';
export interface KeyDef {
  id: string;
  /** Character typed without Shift and with Shift (undefined: not a character key). */
  base?: string;
  shift?: string;
  label: string;
  shiftLabel?: string;
  /** Width in key units. */
  units: number;
  kind: KeyKind;
  row: number;
  /** Centre in keyboard-frame coordinates (mm). */
  x: number;
  z: number;
}

const ROWS: { offset: number; keys: [id: string, label: string, base?: string, shift?: string, units?: number][] }[] = [
  {
    offset: 0,
    keys: [
      ['1', '1', '1', '!'], ['2', '2', '2', '@'], ['3', '3', '3', '#'], ['4', '4', '4', '$'], ['5', '5', '5', '%'],
      ['6', '6', '6', '-'], ['7', '7', '7', '&'], ['8', '8', '8', '*'], ['9', '9', '9', '('], ['0', '0', '0', ')'],
      ['=', '=', '=', '+'], ['BKSP', 'Back Space'],
    ],
  },
  {
    offset: -0.38,
    keys: [
      ['ESC', 'Esc'], ['Q', 'Q', 'Q'], ['W', 'W', 'W'], ['E', 'E', 'E'], ['R', 'R', 'R'], ['T', 'T', 'T'],
      ['Y', 'Y', 'Y'], ['U', 'U', 'U'], ['I', 'I', 'I'], ['O', 'O', 'O'], ['P', 'P', 'P'], ['RETURN', 'Return', '\n'],
    ],
  },
  {
    offset: -0.13,
    keys: [
      ['CTRL', 'Ctrl'], ['A', 'A', 'A'], ['S', 'S', 'S'], ['D', 'D', 'D'], ['F', 'F', 'F'], ['G', 'G', 'G'],
      ['H', 'H', 'H'], ['J', 'J', 'J'], ['K', 'K', 'K'], ['L', 'L', 'L'], [';', ';', ';', ':'], ["'", "'", "'", '"'],
    ],
  },
  {
    offset: 0.38,
    keys: [
      ['LSHIFT', 'Shift'], ['Z', 'Z', 'Z'], ['X', 'X', 'X'], ['C', 'C', 'C'], ['V', 'V', 'V'], ['B', 'B', 'B'],
      ['N', 'N', 'N'], ['M', 'M', 'M'], [',', ',', ',', '/'], ['.', '.', '.', '?'], ['RSHIFT', 'Shift'],
    ],
  },
  {
    offset: 1.26,
    keys: [['SK', 'SK', ' SK'], ['SPACE', '', ' ', undefined, 7], ['GA', 'GA', ' GA']],
  },
];

/** Centre of the union of all rows, in key units from the start of row 1. */
const KB_CENTER_U = (-0.38 + 12) / 2;

function buildKeys(): KeyDef[] {
  const out: KeyDef[] = [];
  ROWS.forEach((row, r) => {
    let u = row.offset;
    for (const [id, label, base, shift, units = 1] of row.keys) {
      const kind: KeyKind = id === 'SPACE' ? 'space' : base === undefined || id === 'SK' || id === 'GA' || id === 'RETURN' ? 'mod' : 'char';
      const isPair = shift !== undefined && /[0-9=;',.]/.test(id);
      out.push({
        id,
        base,
        shift,
        label,
        shiftLabel: isPair ? shift : undefined,
        units,
        kind,
        row: r,
        x: (u + units / 2 - KB_CENTER_U) * KEY.pitch,
        z: (r - 2) * KEY.pitch,
      });
      u += units;
    }
  });
  return out;
}

export const KEYS: readonly KeyDef[] = buildKeys();
export const KEY_BY_ID: ReadonlyMap<string, KeyDef> = new Map(KEYS.map((k) => [k.id, k]));

/** Which key (and whether Shift) produces a character. Lower case maps to the same key. */
export function keyForChar(ch: string): { id: string; shift: boolean } | null {
  if (ch === '\n' || ch === '\r') return { id: 'RETURN', shift: false };
  if (ch === ' ') return { id: 'SPACE', shift: false };
  const c = ch.toUpperCase();
  for (const k of KEYS) {
    if (k.id === 'SK' || k.id === 'GA') continue;
    if (k.base === c) return { id: k.id, shift: false };
    if (k.shift === c) return { id: k.id, shift: true };
  }
  return null;
}

/** Function labels printed above the number row (reference drawing). */
export const FUNCTION_LABELS = [
  'DIAL', 'HANG UP', 'PRINT', 'GREETING', 'SEND\nMEMO', 'MEMO', 'SAVE\nCONVERSATION', 'CLEAR', 'OPTIONS', 'CODE', 'AUTO\nANSWER', 'DIRECTORY',
] as const;
/** Label strip between row 1 and the display panel (world z). */
export const LABEL_STRIP = { front: 17.0, back: 11.0 } as const;

/** Acoustic cups. Left cup holds the TTY's speaker (handset mouthpiece goes here), right cup its microphone. */
export const CUP = {
  x: 76,
  z: -67,
  /** Outer radius where the cup meets the deck. */
  baseR: 41,
  rimY: BODY.height,
  rimOuterR: 37.5,
  rimInnerR: 32.5,
  /** The handset cap rests on this ledge. */
  ledgeY: 60,
  ledgeOuterR: 28,
  wellR: 21,
  grilleY: 51,
  /** Outer surface (radius, y) from the deck up to the top of the rim. */
  outer: [
    [41, 50], [40.4, 58], [39, 70], [38.2, 74.6], [37, 75.8], [35, 76],
  ] as [number, number][],
  /** Inner wall radius as a function of height above the ledge (piecewise linear, used for clearance). */
  innerWall: [
    { y: 60, r: 28 },
    { y: 62, r: 28.2 },
    { y: 74, r: 30.5 },
    { y: 76, r: 32.5 },
  ],
} as const;
/** Distance from a point (horizontal distance d from a cup's axis, height y) to the outside of the cup; negative inside. */
export function cupClearance(d: number, y: number): number {
  const pts: [number, number][] = [[0, CUP.rimY], ...[...CUP.outer].reverse()];
  if (y <= CUP.rimY && y >= 50 && d <= outerRAt(y)) return -1;
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [r0, y0] = pts[i - 1];
    const [r1, y1] = pts[i];
    const dr = r1 - r0;
    const dy = y1 - y0;
    const t = Math.max(0, Math.min(1, ((d - r0) * dr + (y - y0) * dy) / (dr * dr + dy * dy)));
    best = Math.min(best, Math.hypot(d - (r0 + t * dr), y - (y0 + t * dy)));
  }
  return best;
}
function outerRAt(y: number): number {
  const o = CUP.outer;
  if (y >= o[o.length - 1][1]) return o[o.length - 1][0];
  for (let i = 1; i < o.length; i++) if (y <= o[i][1]) return o[i - 1][0] + ((y - o[i - 1][1]) / (o[i][1] - o[i - 1][1])) * (o[i][0] - o[i - 1][0]);
  return o[0][0];
}

export function cupInnerR(y: number): number {
  const w = CUP.innerWall;
  if (y <= w[0].y) return w[0].r;
  for (let i = 1; i < w.length; i++) {
    if (y <= w[i].y) return w[i - 1].r + ((y - w[i - 1].y) / (w[i].y - w[i - 1].y)) * (w[i].r - w[i - 1].r);
  }
  return w[w.length - 1].r;
}

/** Thermal printer between the cups. Paper leaves the slot at the front of the cover. */
export const PRINTER = {
  halfW: 34,
  front: -20,
  back: -114,
  top: 60,
  slotZ: -30,
  paperW: 57.5,
  cols: 24,
  lineH: 3.4,
  /** Longest paper shown above the slot before older lines scroll off (torn off). */
  maxPaper: 52,
  /** Lean toward the user at the slot, and extra curl at the top (radians). */
  lean: (12 * Math.PI) / 180,
  curl: (22 * Math.PI) / 180,
} as const;

/** Handset (classic round-cap type). Local frame: x along the handset, caps' bottom faces at y = 0. */
export const HANDSET = {
  capSpacing: 152,
  capR: 26.5,
  capH: 18,
  handleR: 11,
  handleWidthScale: 1.3,
  /** Handle centre line in the handset's x-y plane; it merges into the cap domes at both ends. */
  handle: [[-76, 28], [-60, 36], [-36, 42], [0, 44], [36, 42], [60, 36], [76, 28]] as [number, number][],
  /** Cord leaves the side of the mouthpiece dome (local -x), above the cup rims. */
  cordExit: { x: -95, y: 26, z: 0 },
} as const;

/** Desk telephone to the left of the TTY, cradle at the back, handset cord jack on its right side. */
export const PHONE = {
  x: -330,
  z: -10,
  halfW: 100,
  front: 105,
  back: -105,
  cradleY: 54,
  padH: 6,
  padR: 22,
  /** Cradle pad centres relative to the phone, and the jack on the right face. */
  padZ: -55,
  jack: { x: 100, y: 16, z: -30 },
  plunger: { r: 4.5, travel: 4 },
} as const;
/** Phone body profile (z, y) relative to the phone centre. */
export const PHONE_PROFILE: readonly { z: number; y: number; r: number }[] = [
  { z: 105, y: 2, r: 2 },
  { z: 105, y: 22, r: 5 },
  { z: 10, y: 46, r: 6 },
  { z: 0, y: PHONE.cradleY, r: 6 },
  { z: -105, y: PHONE.cradleY, r: 7 },
  { z: -105, y: 2, r: 2 },
];
export function phoneTopY(zRel: number): number {
  const p = PHONE_PROFILE;
  if (zRel > p[0].z || zRel < p[p.length - 1].z) return -Infinity;
  let top = 0;
  for (let i = 1; i < p.length - 2; i++) {
    const a = p[i];
    const b = p[i + 1];
    const lo = Math.min(a.z, b.z);
    const hi = Math.max(a.z, b.z);
    if (zRel < lo || zRel > hi) continue;
    top = Math.max(top, a.z === b.z ? Math.max(a.y, b.y) : a.y + ((zRel - a.z) / (b.z - a.z)) * (b.y - a.y));
  }
  return top;
}

/** Coiled cord: helix radius, wire radius, number of turns. */
export const CORD = { coilR: 4.6, wireR: 1.4, turns: 48, straightEnd: 14 } as const;
export const CORD_OUTER = CORD.coilR + CORD.wireR;

export type HandsetPose = 'phone' | 'cups';
export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Rotation about y (radians). */
  yaw: number;
}
export const POSES: Record<HandsetPose, Pose> = {
  cups: { x: 0, y: CUP.ledgeY, z: CUP.z, yaw: 0 },
  phone: { x: PHONE.x, y: PHONE.cradleY + PHONE.padH, z: PHONE.z + PHONE.padZ, yaw: Math.PI },
};

export const TRANSFER = { lift: 70, arc: 25, liftEnd: 0.2, carryEnd: 0.78 } as const;
const smooth = (s: number) => s * s * (3 - 2 * s);

/**
 * Handset pose along the transfer from the phone (t = 0) to the cups (t = 1). Three phases, so
 * the caps never cross a cup rim or cradle pad sideways: lift straight up, carry and turn at
 * height, lower straight down.
 */
export function transferPose(t: number): Pose {
  const a = POSES.phone;
  const b = POSES.cups;
  const s = Math.min(1, Math.max(0, t));
  const high = Math.max(a.y, b.y) + TRANSFER.lift;
  if (s <= TRANSFER.liftEnd) {
    const k = smooth(s / TRANSFER.liftEnd);
    return { x: a.x, z: a.z, yaw: a.yaw, y: a.y + (high - a.y) * k };
  }
  if (s < TRANSFER.carryEnd) {
    const k = smooth((s - TRANSFER.liftEnd) / (TRANSFER.carryEnd - TRANSFER.liftEnd));
    return {
      x: a.x + (b.x - a.x) * k,
      z: a.z + (b.z - a.z) * k,
      y: high + TRANSFER.arc * Math.sin(Math.PI * k),
      yaw: a.yaw + (b.yaw - a.yaw) * k,
    };
  }
  const k = smooth((s - TRANSFER.carryEnd) / (1 - TRANSFER.carryEnd));
  return { x: b.x, z: b.z, yaw: b.yaw, y: high + (b.y - high) * k };
}

/** World position of the cord's end at the handset and its outward direction, for a pose. */
export function handsetCordEnd(p: Pose): { pos: [number, number, number]; dir: [number, number, number] } {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  const e = HANDSET.cordExit;
  // Rotation about y: x' = x cos + z sin, z' = -x sin + z cos.
  return {
    pos: [p.x + e.x * c + e.z * s, p.y + e.y, p.z - e.x * s + e.z * c],
    dir: [-c, 0, s],
  };
}

export const PHONE_JACK_WORLD: [number, number, number] = [PHONE.x + PHONE.jack.x, PHONE.jack.y, PHONE.z + PHONE.jack.z];
