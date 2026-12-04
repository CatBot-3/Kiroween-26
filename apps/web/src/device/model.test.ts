// Physical checks on the built 3D model (tty-3d T3-1.2): nothing floats, nothing passes through
// anything else. Builds the same meshes the browser shows, without textures.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildModel, type TtyModel } from './model.ts';
import {
  BODY, CORD_OUTER, CUP, HANDSET, KB_WELL, KEY, KEY_BOTTOM, PHONE, PHONE_JACK_WORLD, POSES, PRINTER, TRANSFER,
  bodyTopY, cupClearance, cupInnerR, phoneTopY, transferPose, type Pose,
} from './layout.ts';
import { sampleCord } from './cord.ts';
import type { PaperLine } from './paper.ts';

const EPS = 0.05;
const box = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(o, true);
};

function withPose(m: TtyModel, p: Pose) {
  m.setHandsetPose(p);
  m.root.updateMatrixWorld(true);
}

function physicalMeshes(m: TtyModel): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  m.root.traverse((o) => {
    if (o instanceof THREE.Mesh && o !== m.desk && !o.userData.annotation) out.push(o);
  });
  return out;
}

/** Highest point of the TTY at (x, z), within r of the point (conservative for the cord check). */
function ttyTop(x: number, z: number, r: number): number {
  if (Math.abs(x) > BODY.halfW + r || Math.abs(z) > BODY.frontZ + r) return -Infinity;
  const zc = Math.max(BODY.backZ, Math.min(BODY.frontZ, z));
  let top = Math.max(bodyTopY(zc), bodyTopY(Math.min(BODY.frontZ, zc + r)), bodyTopY(Math.max(BODY.backZ, zc - r)));
  if (Math.abs(x) <= PRINTER.halfW + r && z <= PRINTER.front + r && z >= PRINTER.back - r) top = Math.max(top, PRINTER.top + 1);
  return top;
}

function phoneTop(x: number, z: number, r: number): number {
  const zr = z - PHONE.z;
  if (Math.abs(x - PHONE.x) > PHONE.halfW + r || zr > PHONE.front + r || zr < PHONE.back - r) return -Infinity;
  const zc = Math.max(PHONE.back, Math.min(PHONE.front, zr));
  // Cradle pads and raised plungers are the highest parts at the back.
  const nearCradle = Math.abs(zr - PHONE.padZ) <= PHONE.padR + 2 + r;
  return Math.max(phoneTopY(zc), phoneTopY(Math.min(PHONE.front, zc + r)), phoneTopY(Math.max(PHONE.back, zc - r)), nearCradle ? PHONE.cradleY + PHONE.padH + PHONE.plunger.travel : 0);
}

const POSES_TO_CHECK: [string, Pose][] = [
  ['cups', POSES.cups],
  ['phone', POSES.phone],
  ...Array.from({ length: 19 }, (_, i) => [`transfer ${(i + 1) * 5}%`, transferPose((i + 1) / 20)] as [string, Pose]),
];

describe('3D model physical checks (tty-3d T3-1.2)', () => {
  const m = buildModel();
  withPose(m, POSES.cups);

  it('everything is at or above the desk, and the devices stand on their feet', () => {
    for (const o of physicalMeshes(m)) expect(box(o).min.y, o.name).toBeGreaterThanOrEqual(-1e-3);
    const tty = box(m.tty);
    expect(tty.min.y).toBeCloseTo(0, 2);
    const feet = m.tty.children.filter((c) => c.name === 'foot');
    expect(feet).toHaveLength(4);
    for (const f of feet) expect(box(f).min.y).toBeCloseTo(0, 3);
    expect(box(m.parts.tray).min.y).toBeCloseTo(BODY.feetH, 2);
    const pfeet = m.phone.children.filter((c) => c.name === 'phone-foot');
    for (const f of pfeet) expect(box(f).min.y).toBeCloseTo(0, 3);
    expect(box(m.parts.phoneBody).min.y).toBeCloseTo(2, 1);
  });

  it('matches the reference size within 5 mm', () => {
    const shell = box(m.parts.shell);
    expect(shell.max.x - shell.min.x).toBeCloseTo(BODY.width, 0);
    expect(shell.max.z - shell.min.z).toBeCloseTo(BODY.depth, 0);
    const tty = new THREE.Box3();
    for (const n of ['shell', 'tray', 'cupLeft', 'cupRight', 'printer']) tty.union(box(m.parts[n]));
    expect(Math.abs(tty.max.y - BODY.height)).toBeLessThan(0.5);
    expect(Math.abs(tty.max.x - tty.min.x - BODY.width)).toBeLessThan(5);
  });

  it('every keycap sits over the bed with its full travel and stays inside the key well', () => {
    expect(m.keys.size).toBe(50);
    const kb = m.keyboard;
    for (const { mesh, def } of m.keys.values()) {
      const g = mesh.geometry;
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      expect(mesh.position.y + bb.min.y, def.id).toBeCloseTo(KEY_BOTTOM, 6);
      // Pressed fully, the cap meets the bed and goes no further.
      expect(mesh.position.y - KEY.travel + bb.min.y, def.id).toBeCloseTo(KEY.bedTop, 6);
      for (const pressed of [0, KEY.travel]) {
        for (const cx of [bb.min.x, bb.max.x]) for (const cy of [bb.min.y, bb.max.y]) for (const cz of [bb.min.z, bb.max.z]) {
          const local = new THREE.Vector3(cx + mesh.position.x, cy + mesh.position.y - pressed, cz + mesh.position.z);
          const w = local.applyMatrix4(kb.matrixWorld);
          expect(Math.abs(w.x), def.id).toBeLessThan(KB_WELL.halfW);
          expect(w.z, def.id).toBeGreaterThan(17);
          expect(w.z, def.id).toBeLessThan(113);
        }
      }
    }
  });

  it('the handset caps rest on the cup ledges, centred, with the cord end on the left', () => {
    withPose(m, POSES.cups);
    const mouth = box(m.parts.mouthCap);
    const ear = box(m.parts.earCap);
    for (const [b, x] of [
      [mouth, -CUP.x],
      [ear, CUP.x],
    ] as const) {
      expect(Math.abs(b.min.y - CUP.ledgeY)).toBeLessThan(EPS);
      const c = b.getCenter(new THREE.Vector3());
      expect(c.x).toBeCloseTo(x, 1);
      expect(c.z).toBeCloseTo(CUP.z, 1);
    }
    // Caps fit the cups at every height inside them.
    for (let y = CUP.ledgeY; y <= CUP.rimY; y += 0.5) expect(cupInnerR(y) - HANDSET.capR).toBeGreaterThan(1);
    const cord = sampleCord(POSES.cups);
    expect(cord[0].x).toBeLessThan(-CUP.x);
  });

  it('the handset clears the printer and the paper, even with a full length of paper', () => {
    const lines: PaperLine[] = Array.from({ length: 40 }, (_, i) => ({ who: i % 2 ? 'us' : 'them', text: 'X'.repeat(24) }));
    m.setPaper(lines, 1);
    withPose(m, POSES.cups);
    expect(m.paperLength()).toBeCloseTo(PRINTER.maxPaper, 3);
    const handle = m.parts.handle as THREE.Mesh;
    const pos = handle.geometry.getAttribute('position');
    let minOverPrinter = Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(handle.matrixWorld);
      if (Math.abs(v.x) <= PRINTER.halfW + 4) minOverPrinter = Math.min(minOverPrinter, v.y);
    }
    expect(minOverPrinter - PRINTER.top).toBeGreaterThan(20);
    const paper = box(m.parts.paper);
    const hs = box(m.handset);
    expect(paper.intersectsBox(hs)).toBe(false);
    expect(paper.min.y).toBeGreaterThanOrEqual(PRINTER.top);
    // The paper leans toward the user but stays behind the display panel and above it.
    expect(paper.max.z).toBeLessThan(0);
    m.setPaper([], 1);
  });

  it('the handset rests on the cradle pads in the phone pose and presses the plungers', () => {
    withPose(m, POSES.phone);
    m.setPlungersUp(false);
    m.root.updateMatrixWorld(true);
    for (const cap of [m.parts.mouthCap, m.parts.earCap]) {
      const b = box(cap);
      expect(Math.abs(b.min.y - (PHONE.cradleY + PHONE.padH))).toBeLessThan(EPS);
    }
    const pads = m.phone.children.filter((c) => c.name === 'cradle-pad');
    for (const p of pads) expect(box(p).max.y).toBeCloseTo(PHONE.cradleY + PHONE.padH, 3);
    for (const p of m.plungers) expect(box(p).max.y).toBeCloseTo(PHONE.cradleY + PHONE.padH, 3);
    // The mouthpiece (cord end) faces the phone's jack side.
    expect(box(m.parts.mouthCap).getCenter(new THREE.Vector3()).x).toBeGreaterThan(PHONE.x);
    withPose(m, POSES.cups);
  });

  it.each(POSES_TO_CHECK)('the cord stays outside both devices and above the desk (%s)', (_name, pose) => {
    const pts = sampleCord(pose, 400);
    const jack = new THREE.Vector3(...PHONE_JACK_WORLD);
    const r = CORD_OUTER;
    pts.forEach((p, i) => {
      const where = `point ${i} (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
      expect(p.y, where).toBeGreaterThanOrEqual(r - 0.3);
      expect(p.y - ttyTop(p.x, p.z, r), where).toBeGreaterThanOrEqual(r - 0.5);
      for (const side of [-1, 1]) expect(cupClearance(Math.hypot(p.x - side * CUP.x, p.z - CUP.z), p.y), `${where} cup`).toBeGreaterThanOrEqual(r - 0.5);
      if (p.distanceTo(jack) > 15) expect(p.y - phoneTop(p.x, p.z, r), where).toBeGreaterThanOrEqual(r - 0.5);
    });
  });

  it('while carried, the handset stays above everything on the desk', () => {
    const obstacles = [box(m.tty), box(m.phone)].map((b) => b.max.y);
    const paperTop = (() => {
      m.setPaper(Array.from({ length: 40 }, () => ({ who: 'them' as const, text: 'X' })), 1);
      m.root.updateMatrixWorld(true);
      const y = box(m.parts.paper).max.y;
      m.setPaper([], 1);
      return y;
    })();
    const highest = Math.max(...obstacles, paperTop, PHONE.cradleY + PHONE.padH + PHONE.plunger.travel);
    for (let i = 1; i < 40; i++) {
      const t = TRANSFER.liftEnd + ((TRANSFER.carryEnd - TRANSFER.liftEnd) * i) / 40;
      withPose(m, transferPose(t));
      const hs = box(m.handset);
      expect(hs.min.y, `t=${t}`).toBeGreaterThan(highest);
    }
    withPose(m, POSES.cups);
  });
});
