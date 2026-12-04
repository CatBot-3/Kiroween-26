// Renderer, camera, lights and animation for the 3D TTY (tty-3d T3-2, T3-6). The page drives it
// through setVisual() and the action methods; the scene never touches the line engine.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildModel, type PartId, type TtyModel } from './model.ts';
import { KEY, KEY_BOTTOM, KEY_DOWN, KEY_UP, PHONE, POSES, keyForChar, transferPose, type HandsetPose } from './layout.ts';
import type { PaperLine } from './paper.ts';
import type { DeviceSounds } from './sfx.ts';

export interface Shot {
  pos: [number, number, number];
  target: [number, number, number];
}

export type ViewName = 'hero' | 'front' | 'back' | 'left' | 'right' | 'top' | 'underside';

export const VIEWS: Record<ViewName, Shot> = {
  hero: { pos: [60, 400, 560], target: [-150, 30, 0] },
  front: { pos: [0, 210, 560], target: [0, 45, 0] },
  back: { pos: [0, 230, -560], target: [0, 45, 0] },
  left: { pos: [-860, 260, 120], target: [-160, 40, 0] },
  right: { pos: [600, 220, 60], target: [-40, 40, 0] },
  top: { pos: [-150, 1150, 0.1], target: [-150, 0, 0] },
  underside: { pos: [-150, -820, 160], target: [-150, 0, 0] },
};

export const PART_SHOTS: Record<PartId, Shot> = {
  cups: { pos: [170, 250, 110], target: [0, 70, -67] },
  handset: { pos: [-160, 260, 160], target: [-20, 80, -67] },
  display: { pos: [20, 150, 250], target: [5, 44, 0] },
  printer: { pos: [80, 200, 170], target: [0, 85, -35] },
  lights: { pos: [-60, 125, 210], target: [-85, 44, 0] },
  rocker: { pos: [160, 125, 210], target: [100, 44, 0] },
  keyboard: { pos: [0, 310, 330], target: [0, 30, 65] },
  gaSk: { pos: [110, 160, 280], target: [40, 30, 104] },
  back: { pos: [-40, 110, -380], target: [-50, 30, -120] },
  underside: { pos: [-20, -430, 130], target: [-20, 0, 20] },
  phone: { pos: [-200, 330, 430], target: [-300, 40, 0] },
};

/** Canvas shape the shots were framed for: the full-width desktop view, about 17:10. */
export const SHOT_ASPECT = 1.7;

/**
 * A shot moved back along its line of sight so a narrower canvas (a tablet or a phone) sees as much
 * across as the canvas the shot was framed for. The vertical field of view is fixed, so the width
 * seen grows with distance.
 */
export function fitShot(s: Shot, aspect: number): Shot {
  const k = Math.min(2.5, Math.max(1, SHOT_ASPECT / (aspect > 0 ? aspect : SHOT_ASPECT)));
  if (k === 1) return s;
  const [tx, ty, tz] = s.target;
  return { pos: [tx + (s.pos[0] - tx) * k, ty + (s.pos[1] - ty) * k, tz + (s.pos[2] - tz) * k], target: s.target };
}

/**
 * A point on a camera move at progress k (0..1). The target moves in a straight line; the camera
 * swings around it (distance, height angle and turn are interpolated), so a move from the front to
 * the back goes around the model instead of through it.
 */
export function interpolateShot(from: Shot, to: Shot, k: number): Shot {
  const lerp = (a: number, b: number) => a + (b - a) * k;
  const target = from.target.map((t, i) => lerp(t, to.target[i])) as [number, number, number];
  const sph = (s: Shot) => {
    const x = s.pos[0] - s.target[0];
    const y = s.pos[1] - s.target[1];
    const z = s.pos[2] - s.target[2];
    const r = Math.hypot(x, y, z);
    return { r, phi: Math.acos(Math.max(-1, Math.min(1, y / (r || 1)))), theta: Math.atan2(x, z) };
  };
  const a = sph(from);
  const b = sph(to);
  let dTheta = b.theta - a.theta;
  if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
  if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
  const r = lerp(a.r, b.r);
  const phi = lerp(a.phi, b.phi);
  const theta = a.theta + dTheta * k;
  return {
    pos: [target[0] + r * Math.sin(phi) * Math.sin(theta), target[1] + r * Math.cos(phi), target[2] + r * Math.sin(phi) * Math.cos(theta)],
    target,
  };
}

export interface Visual {
  powered: boolean;
  display: string;
  paper: readonly PaperLine[];
  ring: boolean;
  signal: boolean;
  /** Tones going out (left cup) and coming in (right cup). */
  tx: boolean;
  rx: boolean;
}

export type Pick = { kind: 'key'; id: string } | { kind: 'rocker' } | { kind: 'handset' } | { kind: 'part'; id: PartId };

/**
 * Stage mode (site-flow, home page): the camera is placed by the page, not by OrbitControls.
 * `shiftX` and `shiftY` say where the target is drawn, as a fraction of the canvas from its centre
 * (`camera.setViewOffset`), so the model moves across the screen without changing its perspective.
 */
export interface StageView {
  pos: [number, number, number];
  target: [number, number, number];
  roll: number;
  shiftX: number;
  shiftY: number;
  /** 0: the telephone on the desk at its tty-3d place; 1: slid off stage to the left. */
  phone: number;
  /** Handset progress from the phone (0) to the cups (1), along the tty-3d transfer path. */
  handset: number;
}

/** How far the telephone slides off stage (mm, along the desk). */
export const PHONE_TRAVEL = 1100;

/** Parts a stage can light to match the signal-flow diagram (site-polish SP-4.2). */
export type StageHighlight = 'keys' | 'cupLeft' | 'handset';

/** Green of the site's active states, as light on a part; peak emissive intensity per part. */
const HIGHLIGHT_COLOR = new THREE.Color('#8ef0a4');
const HIGHLIGHT_PEAK: Record<StageHighlight, number> = { keys: 0.22, cupLeft: 0.5, handset: 0.28 };

interface KeyAnim {
  t0: number;
  hold: number;
  upSound: boolean;
  /** How far down the key already was when this press started (0 at rest, 1 at the bottom). */
  from: number;
}

/** How far down a key is, 0 (up) to 1 (bottom), `now` seconds into its press. Null once it is back up. */
export function keyDepth(a: { t0: number; hold: number; from: number }, now: number): number | null {
  const t = now - a.t0;
  const down = KEY_DOWN * (1 - a.from);
  if (t < down) return a.from + (1 - a.from) * (t / down);
  if (t < down + a.hold) return 1;
  const u = (t - down - a.hold) / KEY_UP;
  // The spring pushes the cap up fast at first and lets it settle at the top: no bounce.
  if (u < 1) return (1 - u) * (1 - u);
  return null;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function webglAvailable(): boolean {
  if (typeof window === 'undefined' || typeof window.WebGLRenderingContext === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

export class TtyScene {
  readonly model: TtyModel;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  private readonly scene = new THREE.Scene();
  private readonly host: HTMLElement;
  private readonly sounds: DeviceSounds | null;
  private readonly onPick?: (p: Pick) => void;
  private readonly onFrame?: () => void;
  private reducedMotion: boolean;
  private raf = 0;
  private dirty = true;
  private visual: Visual = { powered: false, display: '', paper: [], ring: false, signal: false, tx: false, rx: false };
  private shownLines = 0;
  private feed: { t0: number } | null = null;
  private keyAnims = new Map<string, KeyAnim>();
  private shiftLatched = false;
  private fly: { from: Shot; to: Shot; t0: number; dur: number; done?: () => void } | null = null;
  private handsetMove: { from: number; to: number; t0: number; dur: number; done: () => void } | null = null;
  private handsetT = 1;
  private autoRotate = false;
  private readonly ro: ResizeObserver;
  private readonly raycaster = new THREE.Raycaster();
  private down: { x: number; y: number; t: number } | null = null;
  private readonly pmrem: THREE.PMREMGenerator;
  /** Stage mode: transparent canvas, no controls, no pointer listeners on the canvas. */
  readonly stage: boolean;
  private stageView: StageView | null = null;
  private phoneDx = 0;
  private cursorEl: HTMLElement | null = null;
  private pickHandler: ((p: Pick) => void) | null = null;
  /** Stage mode: materials of each part that can be lit, with the light's level and target (0..1). */
  private readonly highlights = new Map<StageHighlight, { mats: THREE.MeshStandardMaterial[]; level: number; target: number }>();
  private readonly ownMaterials: THREE.Material[] = [];

  constructor(host: HTMLElement, opts: { reducedMotion: boolean; sounds?: DeviceSounds | null; onPick?(p: Pick): void; onFrame?(): void; preserveDrawingBuffer?: boolean; stage?: boolean }) {
    this.host = host;
    this.stage = opts.stage ?? false;
    this.sounds = opts.sounds ?? null;
    this.onPick = opts.onPick;
    this.onFrame = opts.onFrame;
    this.reducedMotion = opts.reducedMotion;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: this.stage, preserveDrawingBuffer: opts.preserveDrawingBuffer ?? false });
    // Pixel ratio capped at 2 on every page (site-polish SP-3.8).
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    if (this.stage) renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    // A stage never takes pointer, wheel or touch input: the page scrolls through it (site-flow SF-3.3).
    renderer.domElement.style.touchAction = this.stage ? 'auto' : 'none';
    if (this.stage) renderer.domElement.style.pointerEvents = 'none';
    host.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.model = buildModel({
      makeCanvas: (w, h) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
      },
    });
    this.model.setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
    this.scene.add(this.model.root);

    this.scene.background = this.stage ? null : new THREE.Color('#0c120e');
    if (this.stage) {
      // No desk on a stage: a shadow-only plane keeps the contact shadows. The power and line
      // cords run off the desk to a wall, so they are left out.
      this.model.desk.visible = false;
      this.model.parts.acCord.visible = false;
      this.model.parts.lineCord.visible = false;
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(2600, 1800), new THREE.ShadowMaterial({ opacity: 0.42 }));
      catcher.rotation.x = -Math.PI / 2;
      catcher.position.set(-150, 0.05, 0);
      catcher.receiveShadow = true;
      catcher.name = 'shadow-catcher';
      this.scene.add(catcher);
      this.initHighlights();
    }
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const env = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.55;

    this.scene.add(new THREE.HemisphereLight('#e6eeff', '#3b2e24', 0.55));
    const key = new THREE.DirectionalLight('#fff4e6', 2.3);
    key.position.set(-320, 760, 480);
    key.target.position.set(-120, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -560;
    sc.right = 560;
    sc.top = 520;
    sc.bottom = -520;
    sc.near = 200;
    sc.far = 2200;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.8;
    key.shadow.radius = 3;
    this.scene.add(key, key.target);
    const fill = new THREE.DirectionalLight('#cfe0ff', 0.55);
    fill.position.set(600, 320, 380);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight('#ffffff', 0.7);
    rim.position.set(-100, 420, -700);
    this.scene.add(rim);

    this.camera = new THREE.PerspectiveCamera(30, 1, 10, 9000);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enabled = !this.stage;
    this.controls.enableDamping = !this.reducedMotion;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 140;
    this.controls.maxDistance = 3600;
    this.controls.zoomSpeed = 0.8;
    this.controls.addEventListener('change', () => (this.dirty = true));
    // Dragging takes over from a camera move; the move's promise still resolves.
    this.controls.addEventListener('start', () => this.cancelFly());
    this.resize();
    this.applyShot(fitShot(VIEWS.hero, this.camera.aspect));

    if (!this.stage) {
      renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
      renderer.domElement.addEventListener('pointerup', this.onPointerUp);
      renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    }
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.setHandsetT(0);
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------- state ----------

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.controls.enableDamping = !on;
    this.dirty = true;
  }

  setVisual(v: Partial<Visual>): void {
    const prev = this.visual;
    this.visual = { ...prev, ...v };
    const s = this.visual;
    this.model.setDisplay(s.display, s.powered);
    this.model.setRocker(s.powered);
    this.model.lamps.power.emissiveIntensity = s.powered ? 2.4 : 0;
    this.model.lamps.signal.emissiveIntensity = s.powered && s.signal ? 3 : 0;
    this.model.lamps.ring.emissiveIntensity = s.ring ? 4.5 : 0;
    if (v.paper) {
      if (v.paper.length < this.shownLines) {
        // Fewer lines than printed: the call was cleared (hang up), start a fresh paper.
        this.shownLines = v.paper.length;
        this.feed = null;
        this.model.setPaper(v.paper, 1);
      } else if (v.paper.length - this.shownLines > 6) {
        // Many new lines at once (page reopened): catch up without a printing run.
        this.shownLines = v.paper.length;
        this.model.setPaper(v.paper, 1);
      }
    }
    this.dirty = true;
  }

  /**
   * Play the press of a key (and Shift if needed). `hold` is how long it stays down (s). The key
   * goes down in KEY_DOWN and comes up in KEY_UP; its click is timed to land when the cap reaches
   * the bottom, and the release tick when it is back at the top (site-polish SP-3.6).
   */
  pressKey(id: string, opts: { shift?: boolean; sound?: boolean; hold?: number } = {}): void {
    if (!this.model.keys.has(id)) return;
    const now = performance.now() / 1000;
    const hold = opts.hold ?? 0.07;
    const sound = opts.sound ?? true;
    // Pressed again while still moving: it goes down from where it is.
    const prev = this.keyAnims.get(id);
    const from = prev ? (keyDepth(prev, now) ?? 0) : 0;
    this.keyAnims.set(id, { t0: now, hold, upSound: sound, from });
    if (opts.shift) this.keyAnims.set('LSHIFT', { t0: now - 0.03, hold: hold + 0.05, upSound: false, from: 0 });
    // The key-down sound bottoms out about 5 ms after it starts (sfx.ts renderKeyDown).
    if (sound) this.sounds?.play('keyDown', { delay: Math.max(0, KEY_DOWN * (1 - from) - 0.005) });
    this.dirty = true;
  }

  /** Press whatever key types `ch`. Returns false if the character has no key. */
  pressChar(ch: string, opts: { sound?: boolean; hold?: number } = {}): boolean {
    const k = keyForChar(ch);
    if (!k) return false;
    this.pressKey(k.id, { ...opts, shift: k.shift });
    return true;
  }

  setShiftLatched(on: boolean): void {
    this.shiftLatched = on;
    this.dirty = true;
  }

  // ---------- camera ----------

  private applyShot(s: Shot): void {
    this.camera.position.set(...s.pos);
    this.controls.target.set(...s.target);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.dirty = true;
  }

  /** Stop a camera move where it is and resolve its promise. */
  private cancelFly(): void {
    const f = this.fly;
    this.fly = null;
    f?.done?.();
  }

  currentShot(): Shot {
    const p = this.camera.position;
    const t = this.controls.target;
    return { pos: [p.x, p.y, p.z], target: [t.x, t.y, t.z] };
  }

  /** Move the camera to a shot; jumps when reduced motion is on. Resolves when it arrives. */
  flyTo(shot: Shot, seconds = 1.2): Promise<void> {
    const to = fitShot(shot, this.camera.aspect);
    if (this.reducedMotion || seconds <= 0) {
      this.cancelFly();
      this.applyShot(to);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.cancelFly();
      this.fly = { from: this.currentShot(), to, t0: performance.now() / 1000, dur: seconds, done: resolve };
      this.dirty = true;
    });
  }

  view(name: ViewName, seconds?: number): Promise<void> {
    return this.flyTo(VIEWS[name], seconds);
  }

  focusPart(id: PartId, seconds?: number): Promise<void> {
    return this.flyTo(PART_SHOTS[id], seconds);
  }

  /** Turn the view around the target (radians) or move closer (factor < 1). */
  orbit(dAzimuth: number, dPolar: number): void {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    sph.theta += dAzimuth;
    sph.phi = Math.min(Math.PI - 0.05, Math.max(0.05, sph.phi + dPolar));
    off.setFromSpherical(sph);
    this.camera.position.copy(this.controls.target).add(off);
    this.cancelFly();
    this.controls.update();
    this.dirty = true;
  }

  zoom(factor: number): void {
    const off = this.camera.position.clone().sub(this.controls.target);
    const len = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, off.length() * factor));
    off.setLength(len);
    this.camera.position.copy(this.controls.target).add(off);
    this.cancelFly();
    this.controls.update();
    this.dirty = true;
  }

  setAutoRotate(on: boolean): void {
    this.autoRotate = on && !this.reducedMotion;
  }

  // ---------- handset ----------

  get handsetAt(): HandsetPose | 'moving' {
    if (this.handsetMove) return 'moving';
    return this.handsetT >= 1 ? 'cups' : 'phone';
  }

  /** Carry the handset to the cups or back to the phone (1.8 s; instant with reduced motion). */
  moveHandset(to: HandsetPose, seconds = 1.8): Promise<void> {
    const target = to === 'cups' ? 1 : 0;
    if (this.handsetT === target && !this.handsetMove) return Promise.resolve();
    this.sounds?.play('handsetUp');
    this.model.setPlungersUp(true);
    if (this.reducedMotion || seconds <= 0) {
      this.handsetMove?.done();
      this.handsetMove = null;
      this.setHandsetT(target);
      this.sounds?.play('handsetDown', { delay: 0.05 });
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.handsetMove?.done();
      this.handsetMove = { from: this.handsetT, to: target, t0: performance.now() / 1000, dur: seconds, done: resolve };
      this.dirty = true;
    });
  }

  private setHandsetT(t: number): void {
    this.handsetT = t;
    const pose = t >= 1 ? POSES.cups : t <= 0 ? POSES.phone : transferPose(t);
    this.model.setHandsetPose(pose);
    this.model.setPlungersUp(t > 0);
    // On a stage the telephone can slide along the desk: the handset and cord move with it.
    if (this.phoneDx) this.model.handset.position.x += this.phoneDx;
    this.model.parts.cord.position.x = this.phoneDx;
    // The handset's label rides with it.
    this.model.anchors.handset.set(pose.x + this.phoneDx, pose.y + 56, pose.z);
    this.dirty = true;
  }

  // ---------- stage highlights (site-polish SP-4.2) ----------

  /**
   * The left cup shares its rubber with the right one and the handset its plastic with the
   * telephone, so on a stage each gets its own copy of the material before it can be lit. Every
   * key already has its own materials. /device never calls this.
   */
  private initHighlights(): void {
    const own = (o: THREE.Object3D): THREE.MeshStandardMaterial[] => {
      const out: THREE.MeshStandardMaterial[] = [];
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.annotation) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const copies = list.map((mat) => {
          const copy = (mat as THREE.MeshStandardMaterial).clone();
          this.ownMaterials.push(copy);
          out.push(copy);
          return copy;
        });
        mesh.material = Array.isArray(mesh.material) ? copies : copies[0];
      });
      return out;
    };
    const keys: THREE.MeshStandardMaterial[] = [];
    for (const { mesh } of this.model.keys.values()) {
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) keys.push(mat as THREE.MeshStandardMaterial);
    }
    const cup = this.model.parts.cupLeft;
    this.highlights.set('keys', { mats: keys, level: 0, target: 0 });
    this.highlights.set('cupLeft', { mats: cup ? own(cup) : [], level: 0, target: 0 });
    this.highlights.set('handset', { mats: own(this.model.handset), level: 0, target: 0 });
  }

  /** Light some parts on a stage (a soft green glow that fades in and out); others go dark. */
  setHighlight(parts: readonly StageHighlight[]): void {
    for (const [name, h] of this.highlights) h.target = parts.includes(name) ? 1 : 0;
    this.dirty = true;
  }

  /** One frame of the highlight fades (about 0.25 s); true while any is still changing. */
  private stepHighlights(dt: number): boolean {
    let moving = false;
    for (const [name, h] of this.highlights) {
      if (h.level === h.target) continue;
      const step = this.reducedMotion ? 1 : dt / 0.25;
      h.level = h.target > h.level ? Math.min(h.target, h.level + step) : Math.max(h.target, h.level - step);
      const k = HIGHLIGHT_PEAK[name] * h.level;
      for (const mat of h.mats) {
        mat.emissive.copy(HIGHLIGHT_COLOR);
        mat.emissiveIntensity = k;
      }
      moving = true;
    }
    return moving;
  }

  // ---------- stage mode (site-flow) ----------

  /** Place the camera, the telephone and the handset for one frame of the home page's story. */
  setStage(v: StageView): void {
    this.stageView = v;
    const dx = -PHONE_TRAVEL * Math.min(1, Math.max(0, v.phone));
    const away = v.phone >= 0.999;
    const m = this.model;
    m.phone.visible = m.handset.visible = m.parts.cord.visible = !away;
    const moved = dx !== this.phoneDx;
    if (moved) {
      this.phoneDx = dx;
      m.phone.position.x = PHONE.x + dx;
    }
    const t = Math.min(1, Math.max(0, v.handset));
    if (!this.handsetMove && (moved || Math.abs(t - this.handsetT) > 1e-4)) this.setHandsetT(t);
    this.applyStageCamera();
  }

  private applyStageCamera(): void {
    const v = this.stageView;
    if (!v) return;
    const c = this.camera;
    c.up.set(0, 1, 0);
    c.position.set(...v.pos);
    c.lookAt(v.target[0], v.target[1], v.target[2]);
    if (v.roll) c.rotateZ(v.roll);
    this.controls.target.set(...v.target);
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    c.setViewOffset(w, h, -v.shiftX * w, -v.shiftY * h, w, h);
    this.dirty = true;
  }

  /**
   * Let an HTML element pick 3D parts with the pointer (the home page's simulator). Taps and
   * clicks pick as on the canvas; a drag over 5 px is never a click. Returns a detach function.
   */
  attachPointer(el: HTMLElement, onPick?: (p: Pick) => void): () => void {
    const cancel = () => {
      this.down = null;
    };
    this.cursorEl = el;
    this.pickHandler = onPick ?? null;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointercancel', cancel);
    return () => {
      el.removeEventListener('pointerdown', this.onPointerDown);
      el.removeEventListener('pointerup', this.onPointerUp);
      el.removeEventListener('pointermove', this.onPointerMove);
      el.removeEventListener('pointercancel', cancel);
      if (this.cursorEl === el) {
        this.cursorEl = null;
        this.pickHandler = null;
      }
      el.style.cursor = '';
    };
  }

  // ---------- picking ----------

  private pickAt(clientX: number, clientY: number): Pick | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.model.pickables, false)[0];
    if (!hit) return null;
    const o = hit.object;
    if (o.userData.keyId) return { kind: 'key', id: o.userData.keyId as string };
    if (o.userData.part === 'rocker') return { kind: 'rocker' };
    if (o.userData.part === 'handset') return { kind: 'handset' };
    if (o.userData.part) return { kind: 'part', id: o.userData.part as PartId };
    return null;
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || performance.now() - d.t > 700) return;
    const p = this.pickAt(e.clientX, e.clientY);
    if (p) (this.pickHandler ?? this.onPick)?.(p);
  };

  private hoverPending = false;
  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.down || this.hoverPending) return;
    this.hoverPending = true;
    requestAnimationFrame(() => {
      this.hoverPending = false;
      const p = this.pickAt(e.clientX, e.clientY);
      const active = p && (p.kind === 'key' || p.kind === 'rocker' || p.kind === 'handset');
      (this.cursorEl ?? this.renderer.domElement).style.cursor = active ? 'pointer' : this.stage ? '' : 'grab';
    });
  };

  /** Where a stage part is on screen (CSS px from the host's top left): the left cup's rim. */
  screenOf(part: 'cupLeft'): { x: number; y: number; visible: boolean } | null {
    const o = this.model.parts[part];
    if (!o) return null;
    const v = o.getWorldPosition(new THREE.Vector3());
    v.y += 74;
    return this.project(v);
  }

  /** Screen position of a world point, in CSS pixels relative to the host. */
  project(v: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const p = v.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((p.x + 1) / 2) * r.width, y: ((1 - p.y) / 2) * r.height, visible: p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 };
  }

  // ---------- frame loop ----------

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyStageCamera();
    this.dirty = true;
  }

  private lastFrame = 0;

  private readonly loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now() / 1000;
    const dt = this.lastFrame ? Math.min(0.1, now - this.lastFrame) : 1 / 60;
    this.lastFrame = now;
    let animating = false;
    if (this.highlights.size && this.stepHighlights(dt)) animating = true;

    if (this.fly) {
      const f = this.fly;
      const k = Math.min(1, (now - f.t0) / f.dur);
      const at = interpolateShot(f.from, f.to, ease(k));
      this.camera.position.set(...at.pos);
      this.controls.target.set(...at.target);
      this.camera.lookAt(this.controls.target);
      if (k >= 1) {
        this.fly = null;
        f.done?.();
      }
      animating = true;
    } else if (this.autoRotate) {
      this.orbit(0.0016, 0);
      animating = true;
    }
    if (!this.stage && this.controls.update()) animating = true;

    if (this.handsetMove) {
      const m = this.handsetMove;
      const k = Math.min(1, (now - m.t0) / m.dur);
      this.setHandsetT(m.from + (m.to - m.from) * k);
      if (k >= 1) {
        this.handsetMove = null;
        this.sounds?.play('handsetDown');
        m.done();
      }
      animating = true;
    }

    // Keys: down fast, hold, up slower; the release tick when the cap is back at the top.
    for (const { mesh, def } of this.model.keys.values()) {
      const a = this.keyAnims.get(def.id);
      let amount = 0;
      if (a) {
        const depth = keyDepth(a, now);
        if (depth === null) {
          if (a.upSound) this.sounds?.play('keyUp');
          this.keyAnims.delete(def.id);
        } else amount = depth;
        animating = true;
      }
      if ((def.id === 'LSHIFT' || def.id === 'RSHIFT') && this.shiftLatched) amount = Math.max(amount, 1);
      const y = KEY_BOTTOM - KEY.travel * Math.max(0, Math.min(1, amount));
      if (mesh.position.y !== y) {
        mesh.position.y = y;
        this.dirty = true;
      }
    }

    // Printer: feed one line at a time.
    const lines = this.visual.paper;
    if (!this.feed && this.shownLines < lines.length) {
      this.feed = { t0: now };
      this.sounds?.play('printerLine');
    }
    if (this.feed) {
      const k = Math.min(1, (now - this.feed.t0) / 0.26);
      this.model.setPaper(lines.slice(0, this.shownLines + 1), this.reducedMotion ? 1 : k);
      if (k >= 1) {
        this.shownLines++;
        this.feed = null;
      }
      animating = true;
    }

    // Sound-wave rings over the cups.
    const waves = this.model.waves;
    for (const [list, on] of [
      [waves.tx, this.visual.tx],
      [waves.rx, this.visual.rx],
    ] as const) {
      list.forEach((m, i) => {
        const mat = m.material as THREE.MeshBasicMaterial;
        if (!on) {
          if (m.visible) {
            m.visible = false;
            this.dirty = true;
          }
          return;
        }
        m.visible = true;
        if (this.reducedMotion) {
          m.visible = i === 0;
          m.scale.setScalar(1.12);
          mat.opacity = 0.6;
        } else {
          const ph = (now * 0.9 + i / list.length) % 1;
          m.scale.setScalar(1 + ph * 0.75);
          mat.opacity = (1 - ph) * 0.6;
          animating = true;
        }
        this.dirty = true;
      });
    }

    // Look from below: hide the desk so the underside can be inspected.
    const under = this.camera.position.y < 0;
    if (!this.stage && this.model.desk.visible === under) {
      this.model.desk.visible = !under;
      this.dirty = true;
    }

    if (animating) this.dirty = true;
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
      this.onFrame?.();
    }
  };

  /** Render now (used by screenshots). */
  renderNow(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.cancelFly();
    this.handsetMove?.done();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointermove', this.onPointerMove);
    this.controls.dispose();
    for (const m of this.ownMaterials) m.dispose();
    this.model.dispose();
    this.scene.environment?.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    el.remove();
  }
}
