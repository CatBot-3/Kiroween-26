// Coiled handset cord (tty-3d T3-1.2). A smooth centre line hangs from the handset's cord exit,
// drops to the desk and rises into the jack on the telephone's right side; the wire is a helix
// around that line, with short straight ends. The centre line is what model.test.ts checks
// against both devices and the desk.
import { CatmullRomCurve3, Curve, Vector3 } from 'three';
import { CORD, CORD_OUTER, PHONE_JACK_WORLD, handsetCordEnd, type Pose } from './layout.ts';

const v = (a: readonly number[]) => new Vector3(a[0], a[1], a[2]);

/**
 * A spline through `pts` that rests on the desk instead of sinking into it: Catmull-Rom curves
 * overshoot below control points that sit on the desk, so the curve is sampled densely, clamped
 * to `minY` and refitted.
 */
export function restingCurve(pts: Vector3[], minY: number, samples = 240): CatmullRomCurve3 {
  const rough = new CatmullRomCurve3(pts, false, 'centripetal');
  const dense = rough.getSpacedPoints(samples).map((p) => (p.y < minY ? p.setY(minY) : p));
  return new CatmullRomCurve3(dense, false, 'centripetal');
}

/** Centre line of the cord for a handset pose. */
export function cordCenter(pose: Pose): CatmullRomCurve3 {
  const end = handsetCordEnd(pose);
  const exit = v(end.pos);
  const dir = v(end.dir).normalize();
  const jack = v(PHONE_JACK_WORLD);
  const jackN = new Vector3(1, 0, 0);
  const e1 = exit.clone().addScaledVector(dir, CORD.straightEnd);
  // The cord leaves the handset sideways, then bends down under its weight.
  const e2 = e1.clone().addScaledVector(dir, 22).add(new Vector3(0, -14, 0));
  const j1 = jack.clone().addScaledVector(jackN, CORD.straightEnd);
  const j2 = j1.clone().addScaledVector(jackN, 8).add(new Vector3(0, -6, 0));
  // Lowest point: resting on the desk between the two ends, a little toward the user.
  const low = e2.clone().lerp(j2, 0.55);
  low.y = CORD_OUTER;
  low.z += 18;
  return restingCurve([exit, e1, e2, low, j2, j1, jack], CORD_OUTER);
}

/** The wire: a helix of CORD.turns around the centre line, straight for the first and last few mm. */
export class CoilCurve extends Curve<Vector3> {
  private readonly frames: { t: Vector3[]; n: Vector3[]; b: Vector3[] };
  private readonly samples: number;
  private readonly center: Curve<Vector3>;
  private readonly length: number;

  constructor(center: Curve<Vector3>) {
    super();
    this.center = center;
    this.samples = 240;
    const f = center.computeFrenetFrames(this.samples, false);
    this.frames = { t: f.tangents, n: f.normals, b: f.binormals };
    this.length = center.getLength();
  }

  override getPoint(t: number, target = new Vector3()): Vector3 {
    const u = Math.min(1, Math.max(0, t));
    const c = this.center.getPointAt(u);
    const i = Math.min(this.samples, Math.round(u * this.samples));
    const n = this.frames.n[i];
    const b = this.frames.b[i];
    // Fade the coil in and out over the straight ends.
    const endFrac = (CORD.straightEnd * 1.4) / this.length;
    const fade = Math.min(1, Math.max(0, Math.min(u, 1 - u) / endFrac - 0.4));
    const r = CORD.coilR * fade;
    const phi = 2 * Math.PI * CORD.turns * u;
    return target.copy(c).addScaledVector(n, Math.cos(phi) * r).addScaledVector(b, Math.sin(phi) * r);
  }
}

/** Points along the centre line, for clearance checks. */
export function sampleCord(pose: Pose, n = 160): Vector3[] {
  const c = cordCenter(pose);
  return Array.from({ length: n + 1 }, (_, i) => c.getPointAt(i / n));
}
