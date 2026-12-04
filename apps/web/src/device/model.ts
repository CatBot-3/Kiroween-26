// three.js meshes for the 3D TTY, the desk telephone, the coiled cord and the desk (tty-3d T3-1).
// Everything is built from layout.ts. Textures come from an injected canvas factory, so Node tests
// (model.test.ts) build the same meshes without a DOM and check them for physical errors.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  BODY, BODY_PROFILE, CORD, CUP, FUNCTION_LABELS, HANDSET, KB_ORIGIN, KB_WELL, KEY, KEY_BOTTOM, KEYS, LABEL_STRIP,
  PANEL_ANGLE, PANEL_CENTER, PANEL_PARTS, PHONE, PHONE_PROFILE, PLATE, PLATE_ANGLE, POSES, PRINTER, VFD,
  type HandsetPose, type KeyDef, type Pose,
} from './layout.ts';
import { CoilCurve, cordCenter, restingCurve } from './cord.ts';
import { drawDots } from './font5x7.ts';
import type { PaperLine } from './paper.ts';

export type MakeCanvas = (w: number, h: number) => HTMLCanvasElement | null;

export type PartId =
  | 'cups' | 'display' | 'printer' | 'lights' | 'rocker' | 'keyboard' | 'gaSk' | 'back' | 'underside' | 'phone' | 'handset';

export interface KeyMesh {
  def: KeyDef;
  mesh: THREE.Mesh;
}

export interface TtyModel {
  root: THREE.Group;
  desk: THREE.Mesh;
  tty: THREE.Group;
  phone: THREE.Group;
  handset: THREE.Group;
  keyboard: THREE.Group;
  keys: Map<string, KeyMesh>;
  rocker: THREE.Mesh;
  lamps: { ring: THREE.MeshStandardMaterial; signal: THREE.MeshStandardMaterial; power: THREE.MeshStandardMaterial };
  plungers: THREE.Mesh[];
  waves: { tx: THREE.Mesh[]; rx: THREE.Mesh[] };
  /** Named meshes used by the physical checks. */
  parts: Record<string, THREE.Object3D>;
  anchors: Record<PartId, THREE.Vector3>;
  pickables: THREE.Object3D[];
  setHandsetPose(p: Pose): void;
  setPlungersUp(up: boolean): void;
  setRocker(on: boolean): void;
  setDisplay(text: string, powered: boolean): void;
  /** Lines printed so far and the feed animation of the newest line (0 = inside, 1 = fully out). */
  setPaper(lines: readonly PaperLine[], feed: number): void;
  paperLength(): number;
  setAnisotropy(n: number): void;
  dispose(): void;
}

// ---------- geometry helpers ----------

interface ProfilePt {
  u: number;
  v: number;
  r: number;
}

/** Closed 2D shape through points, each corner rounded with radius r (quadratic). */
function roundedShape(pts: readonly ProfilePt[]): THREE.Shape {
  const s = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const l1 = Math.hypot(p.u - a.u, p.v - a.v);
    const l2 = Math.hypot(b.u - p.u, b.v - p.v);
    const r = Math.min(p.r, l1 / 2, l2 / 2);
    const p1 = { u: p.u - ((p.u - a.u) / l1) * r, v: p.v - ((p.v - a.v) / l1) * r };
    const p2 = { u: p.u + ((b.u - p.u) / l2) * r, v: p.v + ((b.v - p.v) / l2) * r };
    if (i === 0) s.moveTo(p1.u, p1.v);
    else s.lineTo(p1.u, p1.v);
    if (r > 0) s.quadraticCurveTo(p.u, p.v, p2.u, p2.v);
  }
  s.closePath();
  return s;
}

/**
 * Extrude a (z, y) profile across x. The bevel starts inside the outline (bevelOffset = -bevel),
 * so the widest point of the solid is exactly the profile: nothing grows past the layout.
 */
function extrudeProfile(profile: readonly { z: number; y: number; r: number }[], width: number, bevel: number): THREE.BufferGeometry {
  const shape = roundedShape(profile.map((p) => ({ u: -p.z, v: p.y, r: p.r })));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 10,
  });
  g.rotateY(Math.PI / 2);
  g.translate(-(width / 2 - bevel), 0, 0);
  g.computeVertexNormals();
  return g;
}

function roundedRect(w: number, d: number, r: number, seg: number): [number, number][] {
  const out: [number, number][] = [];
  const cs: [number, number, number][] = [
    [w / 2 - r, -d / 2 + r, -Math.PI / 2],
    [w / 2 - r, d / 2 - r, 0],
    [-w / 2 + r, d / 2 - r, Math.PI / 2],
    [-w / 2 + r, -d / 2 + r, Math.PI],
  ];
  for (const [cx, cz, a0] of cs) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  return out;
}

/** Sculpted keycap: tapered sides with a rolled top edge; group 0 = sides, group 1 = top (legend UVs). */
function keycapGeometry(w: number, d: number): THREE.BufferGeometry {
  const seg = 4;
  const h = KEY.height;
  const shrink = KEY.base - KEY.top;
  const loops = [
    { y: 0, l: roundedRect(w, d, 2.2, seg) },
    { y: h - 1.2, l: roundedRect(w - shrink + 0.9, d - shrink + 0.9, 2.6, seg) },
    { y: h, l: roundedRect(w - shrink, d - shrink, 2.4, seg) },
  ];
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const m = loops[0].l.length;
  for (const lp of loops) for (const [x, z] of lp.l) {
    pos.push(x, lp.y, z);
    uv.push(0, 0);
  }
  for (let k = 0; k < loops.length - 1; k++) {
    for (let i = 0; i < m; i++) {
      const a = k * m + i;
      const b = k * m + ((i + 1) % m);
      const c = (k + 1) * m + ((i + 1) % m);
      const e = (k + 1) * m + i;
      idx.push(a, e, c, a, c, b);
    }
  }
  const sideCount = idx.length;
  // Top face: own vertices so its normal is straight up.
  const tw = w - shrink;
  const td = d - shrink;
  const base = pos.length / 3;
  pos.push(0, h, 0);
  uv.push(0.5, 0.5);
  for (const [x, z] of loops[2].l) {
    pos.push(x, h, z);
    uv.push(x / tw + 0.5, 0.5 - z / td);
  }
  for (let i = 0; i < m; i++) idx.push(base, base + 1 + ((i + 1) % m), base + 1 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.addGroup(0, sideCount, 0);
  g.addGroup(sideCount, idx.length - sideCount, 1);
  g.computeVertexNormals();
  return g;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], name: string): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// ---------- textures ----------

function canvasTexture(make: MakeCanvas | undefined, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture | null {
  const c = make?.(w, h);
  const ctx = c?.getContext('2d');
  if (!c || !ctx) return null;
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SANS = 'Helvetica, Arial, sans-serif';

/** Key legends in an 8x8 atlas, dark print on white (multiplied by the keycap colour). */
function legendAtlas(make: MakeCanvas | undefined, keys: readonly { id: string; draw: (ctx: CanvasRenderingContext2D, s: number) => void }[]) {
  const cell = 128;
  const cols = 8;
  const rows = Math.ceil(keys.length / cols);
  const cellOf = new Map<string, number>();
  const tex = canvasTexture(make, cell * cols, cell * rows, (ctx) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cell * cols, cell * rows);
    keys.forEach((k, i) => {
      ctx.save();
      ctx.translate((i % cols) * cell, Math.floor(i / cols) * cell);
      k.draw(ctx, cell);
      ctx.restore();
    });
  });
  keys.forEach((k, i) => cellOf.set(k.id, i));
  return {
    tex,
    material(id: string, color: string): THREE.MeshStandardMaterial {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
      const i = cellOf.get(id);
      if (tex && i !== undefined) {
        const t = tex.clone();
        t.repeat.set(1 / cols, 1 / rows);
        t.offset.set((i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows);
        t.needsUpdate = true;
        m.map = t;
      }
      return m;
    },
  };
}

function drawTtyLegend(k: KeyDef, ctx: CanvasRenderingContext2D, s: number, unitsW: number) {
  ctx.fillStyle = '#34322e';
  ctx.textBaseline = 'alphabetic';
  // The top face is wider for the space bar; legends are drawn for a 1-unit top face.
  if (k.id === 'SPACE') return;
  if (k.id === 'SK' || k.id === 'GA') {
    ctx.font = `bold ${s * 0.4}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText(k.id === 'SK' ? '←' : '→', s / 2, s * 0.48);
    ctx.font = `bold ${s * 0.24}px ${SANS}`;
    ctx.fillText(k.id, s / 2, s * 0.84);
    return;
  }
  ctx.textAlign = 'left';
  if (k.kind === 'mod') {
    ctx.font = `${s * 0.2}px ${SANS}`;
    const words = k.label.split(' ');
    words.forEach((w, i) => ctx.fillText(w, s * 0.12, s * (0.3 + i * 0.22)));
    return;
  }
  if (k.shiftLabel) {
    ctx.font = `${s * 0.3}px ${SANS}`;
    ctx.fillText(k.shiftLabel, s * 0.14, s * 0.38);
    ctx.font = `${s * 0.36}px ${SANS}`;
    ctx.fillText(k.label, s * 0.14, s * 0.86);
    return;
  }
  ctx.font = `${s * 0.5}px ${SANS}`;
  ctx.fillText(k.label, s * 0.13, s * 0.6);
  void unitsW;
}

// ---------- the model ----------

export function buildModel(opts: { makeCanvas?: MakeCanvas } = {}): TtyModel {
  const make = opts.makeCanvas;
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const std = (p: THREE.MeshStandardMaterialParameters) => track(new THREE.MeshStandardMaterial(p));

  const mat = {
    shell: std({ color: '#c9c2b0', roughness: 0.6 }),
    tray: std({ color: '#8a867e', roughness: 0.72 }),
    bed: std({ color: '#4e4c48', roughness: 0.85 }),
    keyLight: '#e2ddd0',
    keyDark: '#aea898',
    bezel: std({ color: '#2b2d30', roughness: 0.5 }),
    rubber: std({ color: '#1c1c1d', roughness: 0.93, side: THREE.DoubleSide }),
    grille: std({ color: '#3a3b3d', roughness: 0.55, metalness: 0.6 }),
    cover: std({ color: '#c2bba8', roughness: 0.58 }),
    slot: std({ color: '#101010', roughness: 1 }),
    metal: std({ color: '#a7acb1', roughness: 0.32, metalness: 0.85 }),
    phone: std({ color: '#33363a', roughness: 0.56 }),
    phoneKey: '#d9d6cf',
    jack: std({ color: '#141414', roughness: 0.7 }),
    feet: std({ color: '#262626', roughness: 0.95 }),
    paperBack: std({ color: '#f1ede3', roughness: 0.92, side: THREE.BackSide }),
    sticker: std({ color: '#e9e4d6', roughness: 0.8 }),
  };

  const root = new THREE.Group();
  root.name = 'scene-root';
  const parts: Record<string, THREE.Object3D> = {};
  const pickables: THREE.Object3D[] = [];
  const tag = (o: THREE.Object3D, part: PartId) => {
    o.userData.part = part;
    pickables.push(o);
    return o;
  };

  // Desk
  const woodTex = canvasTexture(make, 1024, 1024, (ctx) => {
    ctx.fillStyle = '#3b2e24';
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 260; i++) {
      const y = (i * 1024) / 260 + Math.sin(i * 1.7) * 3;
      ctx.strokeStyle = `rgba(${24 + ((i * 37) % 30)}, ${17 + ((i * 17) % 18)}, ${12 + ((i * 11) % 12)}, ${0.07 + ((i * 13) % 10) / 120})`;
      ctx.lineWidth = 1 + ((i * 7) % 5) * 0.6;
      ctx.beginPath();
      for (let x = 0; x <= 1024; x += 32) ctx.lineTo(x, y + Math.sin(x / 140 + i) * 4 + Math.sin(x / 37 + i * 3) * 1.2);
      ctx.stroke();
    }
  });
  if (woodTex) {
    woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(2.5, 2.5);
    track(woodTex);
  }
  const desk = new THREE.Mesh(track(new THREE.PlaneGeometry(2600, 1800)), std({ color: woodTex ? '#ffffff' : '#3b2e24', map: woodTex, roughness: 0.78 }));
  desk.rotation.x = -Math.PI / 2;
  desk.position.set(-150, 0, 0);
  desk.receiveShadow = true;
  desk.name = 'desk';
  root.add(desk);

  // ---------- TTY ----------
  const tty = new THREE.Group();
  tty.name = 'tty';
  root.add(tty);

  const shell = mesh(track(extrudeProfile(BODY_PROFILE, BODY.width, 2)), mat.shell, 'shell');
  tty.add(shell);
  parts.shell = shell;

  const tray = mesh(track(new RoundedBoxGeometry(BODY.width - 1, BODY.trayTop - BODY.feetH, BODY.depth - 1, 2, 3)), mat.tray, 'tray');
  tray.position.y = (BODY.trayTop + BODY.feetH) / 2;
  tty.add(tray);
  parts.tray = tray;
  tag(tray, 'underside');

  const footGeo = track(new THREE.CylinderGeometry(6, 6.5, BODY.feetH, 20));
  for (const [x, z] of [[-105, 98], [105, 98], [-105, -98], [105, -98]]) {
    const f = mesh(footGeo, mat.feet, 'foot');
    f.position.set(x, BODY.feetH / 2, z);
    tty.add(f);
  }

  // Battery cover and a plain label on the underside.
  const batt = mesh(track(new RoundedBoxGeometry(116, 0.8, 58, 1, 0.3)), std({ color: '#74706a', roughness: 0.75 }), 'battery-cover');
  batt.position.set(-20, BODY.feetH - 0.3, 20);
  tty.add(batt);
  tag(batt, 'underside');
  const latch = mesh(track(new THREE.BoxGeometry(14, 0.6, 4)), mat.feet, 'battery-latch');
  latch.position.set(-20, BODY.feetH - 0.75, 47);
  tty.add(latch);
  const underLabel = canvasTexture(make, 256, 128, (ctx) => {
    ctx.fillStyle = '#ebe6d8';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#333';
    ctx.font = `bold 22px ${SANS}`;
    ctx.fillText('TEXT TELEPHONE', 18, 40);
    ctx.font = `16px ${SANS}`;
    ctx.fillText('9 V DC  650 mA', 18, 70);
    ctx.fillText('6 x AA NiCd', 18, 96);
  });
  const sticker = mesh(track(new THREE.PlaneGeometry(52, 26)), underLabel ? std({ map: track(underLabel), roughness: 0.8 }) : mat.sticker, 'under-label');
  sticker.rotation.x = Math.PI / 2;
  sticker.position.set(72, BODY.feetH - 0.1, -40);
  tty.add(sticker);

  // Keyboard frame: on the plate, tilted with it.
  const keyboard = new THREE.Group();
  keyboard.name = 'keyboard-frame';
  keyboard.position.set(0, KB_ORIGIN.y, KB_ORIGIN.z);
  keyboard.rotation.x = PLATE_ANGLE;
  tty.add(keyboard);

  const wellLen = (113 - 17) / Math.cos(PLATE_ANGLE);
  const bed = mesh(track(new THREE.BoxGeometry(KB_WELL.halfW * 2, KEY.bedTop, wellLen)), mat.bed, 'key-bed');
  bed.position.y = KEY.bedTop / 2;
  keyboard.add(bed);
  tag(bed, 'keyboard');
  const railW = BODY.halfW - 0.5 - KB_WELL.halfW;
  const railGeo = track(new RoundedBoxGeometry(railW, PLATE.wall + 2, wellLen + 0.6, 2, 1.4));
  for (const side of [-1, 1]) {
    const r = mesh(railGeo, mat.shell, 'side-rail');
    r.position.set(side * (KB_WELL.halfW + railW / 2), PLATE.wall / 2 - 1, 0);
    keyboard.add(r);
  }

  // Function labels on the strip above the number row.
  const stripLen = (LABEL_STRIP.front - LABEL_STRIP.back) / Math.cos(PLATE_ANGLE);
  const stripZ = ((LABEL_STRIP.front + LABEL_STRIP.back) / 2 - KB_ORIGIN.z) / Math.cos(PLATE_ANGLE);
  const row1 = KEYS.filter((k) => k.row === 0);
  const stripTex = canvasTexture(make, 2048, 52, (ctx) => {
    ctx.fillStyle = '#c9c2b0';
    ctx.fillRect(0, 0, 2048, 52);
    const pxPerMm = 2048 / (KB_WELL.halfW * 2);
    ctx.fillStyle = '#45433e';
    ctx.textAlign = 'center';
    row1.forEach((k, i) => {
      const cx = (k.x + KB_WELL.halfW) * pxPerMm;
      const lines = FUNCTION_LABELS[i].split('\n');
      ctx.font = `${lines.length > 1 ? 15 : 17}px ${SANS}`;
      lines.forEach((l, j) => ctx.fillText(l, cx, lines.length > 1 ? 22 + j * 17 : 32));
      if (i > 0) {
        ctx.fillRect(cx - (KEY.pitch / 2) * pxPerMm - 1, 10, 2, 32);
      }
    });
  });
  if (stripTex) {
    const strip = mesh(track(new THREE.PlaneGeometry(KB_WELL.halfW * 2, stripLen - 1.4)), std({ map: track(stripTex), roughness: 0.6 }), 'label-strip');
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, PLATE.wall + 0.1, stripZ);
    strip.receiveShadow = true;
    strip.castShadow = false;
    keyboard.add(strip);
  }

  // Keys
  const atlas = legendAtlas(
    make,
    KEYS.map((k) => ({ id: k.id, draw: (ctx: CanvasRenderingContext2D, s: number) => drawTtyLegend(k, ctx, s, k.units) })),
  );
  if (atlas.tex) track(atlas.tex);
  const capGeos = new Map<number, THREE.BufferGeometry>();
  const capGeo = (units: number) => {
    let g = capGeos.get(units);
    if (!g) {
      g = track(keycapGeometry((units - 1) * KEY.pitch + KEY.base, KEY.base));
      capGeos.set(units, g);
    }
    return g;
  };
  const keys = new Map<string, KeyMesh>();
  for (const k of KEYS) {
    const color = k.kind === 'mod' ? mat.keyDark : mat.keyLight;
    const side = std({ color, roughness: 0.5 });
    const top = track(k.id === 'SPACE' ? new THREE.MeshStandardMaterial({ color, roughness: 0.48 }) : atlas.material(k.id, color));
    if (top.map) track(top.map);
    const m = mesh(capGeo(k.units), [side, top], `key-${k.id}`);
    m.position.set(k.x, KEY_BOTTOM, k.z);
    m.userData.keyId = k.id;
    keyboard.add(m);
    pickables.push(m);
    keys.set(k.id, { def: k, mesh: m });
  }

  // Display panel, positioned at the centre of its flat face.
  const panel = new THREE.Group();
  panel.name = 'panel';
  const flatOffset = 1.25;
  panel.position.set(0, PANEL_CENTER.y, PANEL_CENTER.z);
  panel.rotation.x = PANEL_ANGLE;
  panel.translateZ(flatOffset);
  tty.add(panel);
  parts.panel = panel;

  const P = PANEL_PARTS;
  const bezelTex = canvasTexture(make, 2048, 182, (ctx) => {
    const sx = 2048 / P.bezel.w;
    const sy = 182 / P.bezel.h;
    const X = (x: number) => (x + P.bezel.w / 2) * sx;
    const Y = (v: number) => (v + P.bezel.h / 2) * sy;
    ctx.fillStyle = '#2b2d30';
    ctx.fillRect(0, 0, 2048, 182);
    ctx.fillStyle = '#c9c6bf';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 20px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText('SIGNAL', X(P.signalLight.x + 3.4), Y(P.signalLight.v));
    ctx.fillText('POWER', X(P.powerLight.x + 3.4), Y(P.powerLight.v));
    ctx.textAlign = 'right';
    ctx.font = `bold 24px ${SANS}`;
    ctx.fillText('ON', X(P.rocker.x - P.rocker.w / 2 - 3), Y(-4.5));
    ctx.fillText('OFF', X(P.rocker.x - P.rocker.w / 2 - 3), Y(4.5));
    ctx.textAlign = 'center';
    ctx.font = `italic bold 17px ${SANS}`;
    ctx.fillText('TEXT TELEPHONE', X(P.ringFlasher.x), Y(5.2));
    // Window frame
    ctx.strokeStyle = '#1a1b1d';
    ctx.lineWidth = 6;
    ctx.strokeRect(X(P.vfdWindow.x - P.vfdWindow.w / 2) - 4, Y(-P.vfdWindow.h / 2) - 4, P.vfdWindow.w * sx + 8, P.vfdWindow.h * sy + 8);
  });
  const bezel = mesh(track(new THREE.BoxGeometry(P.bezel.w, 1.2, P.bezel.h)), bezelTex ? [mat.bezel, mat.bezel, std({ map: track(bezelTex), roughness: 0.5 }), mat.bezel, mat.bezel, mat.bezel] : mat.bezel, 'bezel');
  bezel.position.y = 0.6;
  panel.add(bezel);
  tag(bezel, 'display');

  // VFD: a dynamic canvas, black base colour with the dots as emission under a glossy face.
  const vfdW = 1024;
  const vfdH = Math.round((vfdW * P.vfdWindow.h) / P.vfdWindow.w);
  const vfdCanvas = make?.(vfdW, vfdH) ?? null;
  const vfdCtx = vfdCanvas?.getContext('2d') ?? null;
  const vfdTex = vfdCanvas ? track(new THREE.CanvasTexture(vfdCanvas)) : null;
  if (vfdTex) vfdTex.colorSpace = THREE.SRGBColorSpace;
  const vfdMat = std({ color: '#050807', emissive: '#ffffff', emissiveMap: vfdTex, emissiveIntensity: vfdTex ? 1.35 : 0, roughness: 0.1, metalness: 0 });
  const vfd = mesh(track(new THREE.PlaneGeometry(P.vfdWindow.w, P.vfdWindow.h)), vfdMat, 'vfd');
  vfd.rotation.x = -Math.PI / 2;
  vfd.position.set(P.vfdWindow.x, 1.3, P.vfdWindow.v);
  vfd.castShadow = false;
  panel.add(vfd);
  tag(vfd, 'display');
  let lastDisplay = '\u0000';
  const setDisplay = (text: string, powered: boolean) => {
    const key = (powered ? '1' : '0') + text;
    if (key === lastDisplay || !vfdCtx || !vfdTex) return;
    lastDisplay = key;
    vfdCtx.fillStyle = '#020403';
    vfdCtx.fillRect(0, 0, vfdW, vfdH);
    const pxPerMm = vfdW / P.vfdWindow.w;
    const pitch = VFD.dotPitch * pxPerMm;
    const cells = VFD.chars;
    const x0 = (vfdW - cells * 6 * pitch + pitch) / 2;
    const y0 = (vfdH - 7 * pitch) / 2;
    const shown = powered ? (text + '_').slice(-cells).padStart(cells, ' ') : ' '.repeat(cells);
    drawDots(vfdCtx, shown, cells, x0, y0, { pitch, dot: 0.72, on: '#6ff7d6', off: powered ? '#0d211c' : '#0a1210', glow: powered ? 9 : 0 });
    vfdTex.needsUpdate = true;
  };
  setDisplay('', false);

  // Lights
  const lamp = (color: string, off: string) => std({ color: off, emissive: color, emissiveIntensity: 0, roughness: 0.25 });
  const lamps = {
    ring: lamp('#ff5522', '#5a2418'),
    signal: lamp('#ffbb33', '#5a4618'),
    power: lamp('#55ff77', '#1f4a26'),
  };
  const flasher = mesh(track(new RoundedBoxGeometry(P.ringFlasher.w, 2.4, P.ringFlasher.h, 2, 0.8)), lamps.ring, 'ring-flasher');
  flasher.position.set(P.ringFlasher.x, 1.2, P.ringFlasher.v);
  panel.add(flasher);
  tag(flasher, 'lights');
  const domeGeo = track(new THREE.SphereGeometry(P.signalLight.r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2));
  for (const [m, p, n] of [
    [lamps.signal, P.signalLight, 'signal-light'],
    [lamps.power, P.powerLight, 'power-light'],
  ] as const) {
    const d = mesh(domeGeo, m, n);
    d.position.set(p.x, 1.2, p.v);
    panel.add(d);
    tag(d, 'lights');
  }

  // Rocker switch: pivots about its centre; the pressed end shows which way it is set.
  const rockerBase = mesh(track(new RoundedBoxGeometry(P.rocker.w + 3, 1.4, P.rocker.h + 3, 1, 0.6)), mat.slot, 'rocker-base');
  rockerBase.position.set(P.rocker.x, 0.9, P.rocker.v);
  panel.add(rockerBase);
  const rocker = mesh(track(new RoundedBoxGeometry(P.rocker.w, 4.2, P.rocker.h, 2, 1.4)), std({ color: '#1f2022', roughness: 0.45 }), 'rocker');
  rocker.position.set(P.rocker.x, 2.4, P.rocker.v);
  rocker.userData.part = 'rocker';
  panel.add(rocker);
  pickables.push(rocker);
  const setRocker = (on: boolean) => {
    rocker.rotation.x = on ? -0.16 : 0.16;
  };
  setRocker(false);

  // Acoustic cups (rubber), with the speaker grille in the left cup and the microphone in the right.
  const cupProfile = [
    [CUP.outer[0][0], BODY.rearDeckY - 0.4], ...CUP.outer.slice(1), [33.4, 75.8],
    [CUP.rimInnerR, 75], [30.5, 73.5], [28.2, 62], [CUP.ledgeOuterR, CUP.ledgeY + 0.4], [27.6, CUP.ledgeY],
    [CUP.wellR + 0.4, CUP.ledgeY], [CUP.wellR, CUP.ledgeY - 0.4], [CUP.wellR, CUP.grilleY],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const cupGeo = track(new THREE.LatheGeometry(cupProfile, 64));
  const grilleTex = (kind: 'speaker' | 'mic') =>
    canvasTexture(make, 256, 256, (ctx) => {
      ctx.fillStyle = '#4a4c4f';
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#0c0c0c';
      if (kind === 'speaker') {
        for (let y = 14; y < 256; y += 18) for (let x = 14 + ((y / 18) % 2) * 9; x < 256; x += 18) {
          if (Math.hypot(x - 128, y - 128) < 116) {
            ctx.beginPath();
            ctx.arc(x, y, 5.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.strokeStyle = '#0c0c0c';
        for (let r = 22; r < 120; r += 16) {
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(128, 128, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(128, 128, 12, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  const cups: THREE.Mesh[] = [];
  for (const [side, kind] of [
    [-1, 'speaker'],
    [1, 'mic'],
  ] as const) {
    const c = mesh(cupGeo, mat.rubber, kind === 'speaker' ? 'cup-left' : 'cup-right');
    c.position.set(side * CUP.x, 0, CUP.z);
    tty.add(c);
    tag(c, 'cups');
    cups.push(c);
    const gt = grilleTex(kind);
    const g = mesh(track(new THREE.CircleGeometry(CUP.wellR, 40)), gt ? std({ map: track(gt), roughness: 0.5, metalness: 0.5 }) : mat.grille, `grille-${kind}`);
    g.rotation.x = -Math.PI / 2;
    g.position.set(side * CUP.x, CUP.grilleY + 0.05, CUP.z);
    tty.add(g);
  }
  parts.cupLeft = cups[0];
  parts.cupRight = cups[1];

  // Printer cover, paper slot and tear bar.
  const printerLen = PRINTER.front - PRINTER.back;
  const printer = mesh(track(new RoundedBoxGeometry(PRINTER.halfW * 2, PRINTER.top - BODY.rearDeckY + 2, printerLen, 3, 2.2)), mat.cover, 'printer');
  printer.position.set(0, (PRINTER.top + BODY.rearDeckY - 2) / 2, (PRINTER.front + PRINTER.back) / 2);
  tty.add(printer);
  tag(printer, 'printer');
  parts.printer = printer;
  const slot = mesh(track(new THREE.BoxGeometry(PRINTER.paperW + 3, 0.3, 1.8)), mat.slot, 'paper-slot');
  slot.position.set(0, PRINTER.top + 0.1, PRINTER.slotZ);
  tty.add(slot);
  const tear = mesh(track(new THREE.BoxGeometry(PRINTER.paperW + 4, 0.8, 2.6)), mat.metal, 'tear-bar');
  tear.position.set(0, PRINTER.top + 0.4, PRINTER.slotZ + 2.5);
  tty.add(tear);
  const pressTex = canvasTexture(make, 256, 64, (ctx) => {
    ctx.fillStyle = '#c2bba8';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#77736a';
    ctx.font = `italic bold 30px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PRESS HERE', 128, 32);
  });
  if (pressTex) {
    const ph = mesh(track(new THREE.PlaneGeometry(34, 8.5)), std({ map: track(pressTex), roughness: 0.55 }), 'press-here');
    ph.rotation.x = -Math.PI / 2;
    ph.position.set(0, PRINTER.top + 0.1, PRINTER.back + 12);
    ph.castShadow = false;
    tty.add(ph);
  }

  // Paper: a strip leaving the slot, leaning toward the user and curling further near the top.
  const paperPxPerMm = 512 / PRINTER.paperW;
  const paperCanvas = make?.(512, Math.round(PRINTER.maxPaper * paperPxPerMm)) ?? null;
  const paperCtx = paperCanvas?.getContext('2d') ?? null;
  const paperTex = paperCanvas ? track(new THREE.CanvasTexture(paperCanvas)) : null;
  if (paperTex) {
    paperTex.colorSpace = THREE.SRGBColorSpace;
    paperTex.anisotropy = 4;
  }
  const paperMat = std({ color: '#f4f1e8', map: paperTex, roughness: 0.9, side: THREE.FrontSide });
  const paperFront = mesh(new THREE.BufferGeometry(), paperMat, 'paper');
  const paperBack = mesh(paperFront.geometry, mat.paperBack, 'paper-back');
  paperFront.castShadow = paperBack.castShadow = true;
  tty.add(paperFront, paperBack);
  tag(paperFront, 'printer');
  parts.paper = paperFront;
  let paperLen = 0;
  const paperGeometry = (len: number) => {
    const n = 28;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let y = PRINTER.top + 0.1;
    let z = PRINTER.slotZ;
    const w = PRINTER.paperW / 2;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * len;
      if (i > 0) {
        const ds = len / n;
        const sm = s - ds / 2;
        const a = PRINTER.lean + PRINTER.curl * (sm / PRINTER.maxPaper) ** 2;
        y += Math.cos(a) * ds;
        z += Math.sin(a) * ds;
      }
      const v = s / PRINTER.maxPaper;
      pos.push(-w, y, z, w, y, z);
      uv.push(0, v, 1, v);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  let lastPaperKey = '';
  const setPaper = (lines: readonly PaperLine[], feed: number) => {
    const n = lines.length;
    const k = `${n}:${feed.toFixed(3)}:${n ? lines[n - 1].text : ''}`;
    if (k === lastPaperKey) return;
    lastPaperKey = k;
    const lineH = PRINTER.lineH;
    // Newest line rises out of the slot as `feed` goes 0 -> 1.
    const base = 2.4 - (1 - feed) * lineH;
    const top = n ? base + (n - 1) * lineH + lineH * 0.8 : 0;
    const len = Math.min(PRINTER.maxPaper, Math.max(7, top + 1.5));
    if (Math.abs(len - paperLen) > 1e-3) {
      const old = paperFront.geometry;
      const g = paperGeometry(len);
      paperFront.geometry = g;
      paperBack.geometry = g;
      old.dispose();
      paperLen = len;
    }
    if (!paperCtx || !paperCanvas || !paperTex) return;
    const H = paperCanvas.height;
    paperCtx.fillStyle = '#f4f1e8';
    paperCtx.fillRect(0, 0, 512, H);
    paperCtx.fillStyle = '#25242c';
    paperCtx.textBaseline = 'middle';
    const fontPx = 25;
    paperCtx.font = `bold ${fontPx}px ui-monospace, Menlo, Consolas, monospace`;
    const charW = (PRINTER.paperW - 8) / PRINTER.cols;
    for (let i = 0; i < n; i++) {
      const s = base + (n - 1 - i) * lineH;
      if (s < -lineH / 2 || s > len + lineH) continue;
      const yPx = H - s * paperPxPerMm;
      const text = lines[i].text;
      for (let c = 0; c < text.length; c++) {
        paperCtx.fillText(text[c], (4 + c * charW) * paperPxPerMm, yPx);
      }
    }
    // Paper texture follows the geometry: v = s / maxPaper.
    paperTex.needsUpdate = true;
  };
  setPaper([], 1);

  // Back panel: AC adapter jack and two telephone jacks, a recessed label area.
  const backZ = BODY.backZ - 0.35;
  const acJack = mesh(track(new THREE.CylinderGeometry(4.2, 4.2, 0.8, 24)), mat.jack, 'ac-jack');
  acJack.rotation.x = Math.PI / 2;
  acJack.position.set(95, 26, backZ);
  tty.add(acJack);
  tag(acJack, 'back');
  const pin = mesh(track(new THREE.CylinderGeometry(1, 1, 1.2, 12)), mat.metal, 'ac-pin');
  pin.rotation.x = Math.PI / 2;
  pin.position.set(95, 26, backZ - 0.3);
  tty.add(pin);
  for (const x of [75, 60]) {
    const j = mesh(track(new THREE.BoxGeometry(10.5, 9, 0.8)), mat.jack, 'phone-jack');
    j.position.set(x, 26, backZ);
    tty.add(j);
    tag(j, 'back');
  }
  const backLabel = mesh(track(new THREE.BoxGeometry(70, 16, 0.6)), mat.tray, 'back-label');
  backLabel.position.set(-70, 28, backZ + 0.05);
  tty.add(backLabel);
  tag(backLabel, 'back');

  // AC adapter cord from the back jack, along the desk out of view.
  const acCurve = restingCurve([
    new THREE.Vector3(95, 26, backZ - 0.5),
    new THREE.Vector3(95, 26, backZ - 14),
    new THREE.Vector3(97, 14, backZ - 34),
    new THREE.Vector3(104, 1.8, backZ - 70),
    new THREE.Vector3(130, 1.8, backZ - 260),
    new THREE.Vector3(170, 1.8, backZ - 700),
  ], 1.8);
  const acCord = mesh(track(new THREE.TubeGeometry(acCurve, 160, 1.8, 10, false)), mat.feet, 'ac-cord');
  tty.add(acCord);
  parts.acCord = acCord;

  // ---------- Telephone ----------
  const phone = new THREE.Group();
  phone.name = 'phone';
  phone.position.set(PHONE.x, 0, PHONE.z);
  root.add(phone);
  const phoneBody = mesh(track(extrudeProfile(PHONE_PROFILE, PHONE.halfW * 2, 4)), mat.phone, 'phone-body');
  phone.add(phoneBody);
  tag(phoneBody, 'phone');
  parts.phoneBody = phoneBody;
  const pfoot = track(new THREE.CylinderGeometry(5, 5, 2, 16));
  for (const [x, z] of [[-80, 85], [80, 85], [-80, -85], [80, -85]]) {
    const f = mesh(pfoot, mat.feet, 'phone-foot');
    f.position.set(x, 1, z);
    phone.add(f);
  }
  // Keypad on the front slope.
  const slopeA = Math.atan2(PHONE_PROFILE[2].y - PHONE_PROFILE[1].y, PHONE_PROFILE[1].z - PHONE_PROFILE[2].z);
  const keypad = new THREE.Group();
  const kpZ = 58;
  keypad.position.set(0, PHONE_PROFILE[1].y + ((PHONE_PROFILE[1].z - kpZ) / (PHONE_PROFILE[1].z - PHONE_PROFILE[2].z)) * (PHONE_PROFILE[2].y - PHONE_PROFILE[1].y), kpZ);
  keypad.rotation.x = slopeA;
  phone.add(keypad);
  const padLabels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
  const padAtlas = legendAtlas(
    make,
    padLabels.map((l) => ({
      id: l,
      draw: (ctx: CanvasRenderingContext2D, s: number) => {
        ctx.fillStyle = '#2a2a2a';
        ctx.font = `bold ${s * 0.62}px ${SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(l, s / 2, s * 0.55);
      },
    })),
  );
  if (padAtlas.tex) track(padAtlas.tex);
  const padGeo = track(keycapGeometry(14, 11));
  padLabels.forEach((l, i) => {
    const side = std({ color: mat.phoneKey, roughness: 0.45 });
    const top = track(padAtlas.material(l, mat.phoneKey));
    if (top.map) track(top.map);
    const k = mesh(padGeo, [side, top], `phone-key-${l}`);
    k.scale.y = 0.55;
    k.position.set(((i % 3) - 1) * 19, -1.2, (Math.floor(i / 3) - 1.5) * 15.5);
    keypad.add(k);
    tag(k, 'phone');
  });
  // Cradle pads and hook-switch plungers.
  const padGeoC = track(new THREE.CylinderGeometry(PHONE.padR, PHONE.padR + 1.5, PHONE.padH + 2, 40));
  for (const side of [-1, 1]) {
    const p = mesh(padGeoC, mat.feet, 'cradle-pad');
    p.position.set(side * (HANDSET.capSpacing / 2), PHONE.cradleY + PHONE.padH / 2 - 1, PHONE.padZ);
    phone.add(p);
    tag(p, 'phone');
  }
  const plungerGeo = track(new THREE.CylinderGeometry(PHONE.plunger.r, PHONE.plunger.r, 10, 20));
  const plungers: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const p = mesh(plungerGeo, std({ color: '#6d7075', roughness: 0.5 }), 'plunger');
    p.position.set(side * 62, 0, PHONE.padZ + 6);
    phone.add(p);
    plungers.push(p);
  }
  const setPlungersUp = (up: boolean) => {
    for (const p of plungers) p.position.y = PHONE.cradleY + PHONE.padH - 5 + (up ? PHONE.plunger.travel : 0);
  };
  setPlungersUp(false);
  const pjack = mesh(track(new THREE.BoxGeometry(0.8, 9, 8)), mat.jack, 'phone-cord-jack');
  pjack.position.set(PHONE.jack.x + 0.3, PHONE.jack.y, PHONE.jack.z);
  phone.add(pjack);
  // Line cord out of the back of the phone, along the desk.
  const lineCurve = restingCurve([
    new THREE.Vector3(-30, 10, PHONE.back + 0.5),
    new THREE.Vector3(-30, 10, PHONE.back - 10),
    new THREE.Vector3(-34, 1.6, PHONE.back - 40),
    new THREE.Vector3(-60, 1.6, PHONE.back - 300),
    new THREE.Vector3(-90, 1.6, PHONE.back - 700),
  ], 1.6);
  const lineCord = mesh(track(new THREE.TubeGeometry(lineCurve, 120, 1.6, 8, false)), std({ color: '#c8c4ba', roughness: 0.6 }), 'line-cord');
  phone.add(lineCord);
  parts.lineCord = lineCord;

  // ---------- Handset ----------
  const handset = new THREE.Group();
  handset.name = 'handset';
  root.add(handset);
  // Each cap is one lathe: the flat face that goes into a cup, a short wall, then a dome that
  // narrows into the handle.
  const capProfile = [
    [0, 0], [HANDSET.capR - 3, 0], [HANDSET.capR - 0.8, 0.6], [HANDSET.capR, 2.6], [HANDSET.capR, 10],
    [HANDSET.capR - 1.4, 14.5], [HANDSET.capR - 4.5, 18], [21, 20.6], [17, 23.4], [14, 26.4], [12.6, 29], [12.2, 31], [0, 31],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const capGeoH = track(new THREE.LatheGeometry(capProfile, 56));
  const faceTex = (kind: 'ear' | 'mouth') =>
    canvasTexture(make, 128, 128, (ctx) => {
      ctx.fillStyle = '#3d4044';
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#111';
      const holes = kind === 'ear' ? [[64, 64], [64, 40], [64, 88], [40, 64], [88, 64], [47, 47], [81, 47], [47, 81], [81, 81]] : [];
      if (kind === 'mouth') for (let a = 0; a < 12; a++) holes.push([64 + Math.cos((a * Math.PI) / 6) * 30, 64 + Math.sin((a * Math.PI) / 6) * 30]);
      if (kind === 'mouth') holes.push([64, 64]);
      for (const [x, y] of holes) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  const caps: THREE.Mesh[] = [];
  for (const [side, kind] of [
    [-1, 'mouth'],
    [1, 'ear'],
  ] as const) {
    const c = mesh(capGeoH, mat.phone, kind === 'mouth' ? 'mouth-cap' : 'ear-cap');
    c.position.x = side * (HANDSET.capSpacing / 2);
    c.scale.z = 1.0;
    handset.add(c);
    tag(c, 'handset');
    caps.push(c);
    const ft = faceTex(kind);
    const f = mesh(track(new THREE.CircleGeometry(19, 40)), ft ? std({ map: track(ft), roughness: 0.5 }) : mat.phone, `${kind}-face`);
    f.rotation.x = Math.PI / 2;
    f.position.set(side * (HANDSET.capSpacing / 2), -0.02, 0);
    handset.add(f);
  }
  parts.mouthCap = caps[0];
  parts.earCap = caps[1];
  const handleCurve = new THREE.CatmullRomCurve3(
    HANDSET.handle.map(([x, y]) => new THREE.Vector3(x, y, 0)),
    false,
    'centripetal',
  );
  const handle = mesh(track(new THREE.TubeGeometry(handleCurve, 80, HANDSET.handleR, 20, false)), mat.phone, 'handle');
  handle.scale.z = HANDSET.handleWidthScale;
  handset.add(handle);
  tag(handle, 'handset');
  parts.handle = handle;
  const endGeo = track(new THREE.SphereGeometry(HANDSET.handleR, 20, 12));
  for (const i of [0, HANDSET.handle.length - 1]) {
    const [x, y] = HANDSET.handle[i];
    const e = mesh(endGeo, mat.phone, 'handle-end');
    e.position.set(x, y, 0);
    e.scale.z = HANDSET.handleWidthScale;
    handset.add(e);
    tag(e, 'handset');
  }
  // The cord's strain relief on the mouthpiece dome.
  const relief = mesh(track(new THREE.CylinderGeometry(2.6, 3.4, 9, 16)), mat.phone, 'cord-relief');
  relief.rotation.z = Math.PI / 2;
  relief.position.set(HANDSET.cordExit.x + 3.5, HANDSET.cordExit.y, 0);
  handset.add(relief);
  handset.userData.handleCurve = handleCurve;

  // Coiled cord
  const cord = mesh(new THREE.BufferGeometry(), mat.phone, 'cord');
  root.add(cord);
  parts.cord = cord;
  const setHandsetPose = (p: Pose) => {
    handset.position.set(p.x, p.y, p.z);
    handset.rotation.set(0, p.yaw, 0);
    const old = cord.geometry;
    cord.geometry = new THREE.TubeGeometry(new CoilCurve(cordCenter(p)), CORD.turns * 14, CORD.wireR, 6, false);
    old.dispose();
  };

  // Sound-wave rings (annotations, not physical parts): left cup sends, right cup receives.
  const waveGeo = track(new THREE.TorusGeometry(CUP.rimOuterR + 2, 0.7, 8, 72));
  const waves = { tx: [] as THREE.Mesh[], rx: [] as THREE.Mesh[] };
  for (const [list, side, color] of [
    [waves.tx, -1, '#ffd166'],
    [waves.rx, 1, '#9dffb0'],
  ] as const) {
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(waveGeo, track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false })));
      m.rotation.x = -Math.PI / 2;
      m.position.set(side * CUP.x, CUP.rimY + 1.5, CUP.z);
      m.visible = false;
      m.name = 'wave';
      m.userData.annotation = true;
      root.add(m);
      list.push(m);
    }
  }

  const anchors: Record<PartId, THREE.Vector3> = {
    cups: new THREE.Vector3(CUP.x + 20, CUP.rimY + 8, CUP.z + 30),
    handset: new THREE.Vector3(0, 108, CUP.z),
    display: new THREE.Vector3(5, PANEL_CENTER.y + 4, PANEL_CENTER.z + 4),
    printer: new THREE.Vector3(0, PRINTER.top + 40, PRINTER.slotZ + 12),
    lights: new THREE.Vector3(P.ringFlasher.x, PANEL_CENTER.y + 4, PANEL_CENTER.z + 2),
    rocker: new THREE.Vector3(P.rocker.x, PANEL_CENTER.y + 5, PANEL_CENTER.z + 2),
    keyboard: new THREE.Vector3(0, 46, 70),
    gaSk: new THREE.Vector3(KEYS.find((k) => k.id === 'GA')!.x, 40, 104),
    back: new THREE.Vector3(75, 30, BODY.backZ - 2),
    underside: new THREE.Vector3(-20, 2, 20),
    phone: new THREE.Vector3(PHONE.x, 62, PHONE.z + 60),
  };

  setHandsetPose(POSES.cups);

  return {
    root, desk, tty, phone, handset, keyboard, keys, rocker, lamps, plungers, waves, parts, anchors, pickables,
    setHandsetPose,
    setPlungersUp,
    setRocker,
    setDisplay,
    setPaper,
    paperLength: () => paperLen,
    setAnisotropy(n: number) {
      for (const k of keys.values()) {
        const top = (k.mesh.material as THREE.MeshStandardMaterial[])[1];
        if (top.map) top.map.anisotropy = n;
      }
      if (woodTex) woodTex.anisotropy = n;
    },
    dispose() {
      cord.geometry.dispose();
      paperFront.geometry.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

export const HANDSET_POSES = POSES;
export type { HandsetPose };
