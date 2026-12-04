// The home page's one WebGL canvas (site-flow SF-3). Lazy-loaded after the hero has painted; it
// shares the three.js chunk with /device. It draws the story position of the page's StoryClock
// (site-polish SP-3.1): the clock damps the scroll, this places the camera, the telephone and the
// handset for that position. Native scroll only; the canvas never takes input.
import { useEffect, useRef } from 'react';
import { TtyScene } from '../device/scene.ts';
import type { DeviceSounds } from '../device/sfx.ts';
import { anchorFor } from './env.ts';
import { beatAt, cameraFor, FLOW_PARTS, flowLit, flyArc, KEYFRAMES, movePose, POSES, type Box, type PoseName } from './story.ts';
import type { StoryClock } from './storyClock.ts';

export interface StageProps {
  sounds: DeviceSounds;
  clock: StoryClock;
  reducedMotion: boolean;
  /** Pinned beats (wide screens with motion): the diagram's nodes light the matching 3D parts. */
  pinned: boolean;
  /** `?shot=<pose>`: hold one pose filling the window, for the stills (device-shots.mjs --home). */
  shot: PoseName | null;
  debug: boolean;
  onReady(scene: TtyScene | null): void;
}

/** Narrow screens keep the slots in the flow, far apart. */
const NARROW = '(max-width: 759px)';

/**
 * A slot's box when the page is `shift` px further down than now (site-polish SP-3.3). A sticky
 * slot is drawn where it sticks (below the bar), so a pair scrolling away never drags the TTY
 * with it; any other slot moves with the page.
 */
function slotBox(name: string, shift: number, fallback: Box, live = false): Box {
  const el = document.querySelector(`[data-slot="${name}"]`);
  if (!el) return fallback;
  const r = el.getBoundingClientRect();
  if (live) return { x: r.left, y: r.top, w: r.width, h: r.height };
  const cs = getComputedStyle(el);
  if (cs.position === 'sticky') return { x: r.left, y: parseFloat(cs.top) || 0, w: r.width, h: r.height };
  return { x: r.left, y: r.top - shift, w: r.width, h: r.height };
}

export default function Stage({ sounds, clock, reducedMotion, pinned, shot, debug, onReady }: StageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const scene = new TtyScene(host, { reducedMotion: reducedRef.current, sounds, stage: true, preserveDrawingBuffer: debug });
    const mq = window.matchMedia(NARROW);
    let lastHandset: number | null = null;

    /** A line from node 4's left edge to the left cup on screen; transforms and opacity only. */
    const placePointer = (show: boolean) => {
      const el = pointerRef.current;
      if (!el) return;
      const node = document.querySelector('.node-cups');
      const cup = show && node ? scene.screenOf('cupLeft') : null;
      if (!cup || !node || !cup.visible) {
        if (el.dataset.on) delete el.dataset.on;
        return;
      }
      const r = node.getBoundingClientRect();
      const x1 = r.left - 6;
      const y1 = r.top + r.height / 2;
      const len = Math.max(0, Math.hypot(cup.x - x1, cup.y - y1) - 10);
      const angle = Math.atan2(cup.y - y1, cup.x - x1);
      const line = el.firstElementChild as HTMLElement | null;
      const dot = el.lastElementChild as HTMLElement | null;
      if (line) line.style.transform = `translate(${x1}px, ${y1}px) rotate(${angle}rad) scaleX(${len})`;
      if (dot) dot.style.transform = `translate(${cup.x}px, ${cup.y}px)`;
      el.dataset.on = 'true';
    };

    const draw = (pos: number, target: number, settled: boolean) => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const full: Box = { x: 0, y: 0, w: W, h: H };
      if (shot) {
        scene.setStage({ ...cameraFor(POSES[shot], { x: W * 0.04, y: H * 0.04, w: W * 0.92, h: H * 0.92 }, W, H), phone: POSES[shot].phone, handset: POSES[shot].handset });
        host.dataset.pose = shot;
        host.dataset.settled = 'true';
        return;
      }
      const last = KEYFRAMES.length - 1;
      const k = Math.max(0, Math.min(last, Math.floor(pos)));
      const t = k >= last ? 0 : Math.min(1, Math.max(0, pos - k));
      const a = KEYFRAMES[k];
      const b = KEYFRAMES[Math.min(k + 1, last)];
      const narrow = mq.matches;
      // How far the page would scroll to reach a story position: the anchors' centres now, against
      // the middle of the window. The shown position lags the scroll while it is damped, so slots
      // that move with the page are drawn where they are at the shown position.
      const c = KEYFRAMES.map((f) => {
        const el = anchorFor(f.anchor, narrow);
        if (!el) return Number.NaN;
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      const offset = (p: number) => {
        const i = Math.max(0, Math.min(last, Math.floor(p)));
        const f = i >= last ? 0 : p - i;
        const y = c[i] + f * ((c[Math.min(i + 1, last)] ?? c[i]) - c[i]);
        return Number.isFinite(y) ? y - H / 2 : 0;
      };
      const lag = offset(pos) - offset(target);
      const e = t;
      let box: Box;
      if (reducedRef.current) {
        // Reduced motion: no flights, each section's end state in its own slot, as it scrolls (SF-3.5).
        box = slotBox(a.slot, 0, full, true);
      } else if (a.slot === b.slot || t === 0) {
        box = slotBox(a.slot, lag, full);
      } else if (narrow) {
        // On narrow screens the slots are in the flow, far apart: the TTY scrolls with one slot and
        // changes to the next halfway, while both are off screen, instead of flying across the text.
        // The camera keeps turning all the way, so the TTY scrolls in still turning (SP-3.7).
        box = slotBox(t < 0.5 ? a.slot : b.slot, lag, full);
      } else {
        // A flight (SP-3.3): from the box at the start anchor to the box at the end anchor, on an
        // arc. Scrolling past the last anchor is counted too, so the landing meets the slot.
        const past = offset(target);
        box = flyArc(slotBox(a.slot, offset(k) - past, full), slotBox(b.slot, offset(k + 1) - past, full), t);
      }
      const pose = movePose(POSES[a.pose], POSES[b.pose], e);
      scene.setStage({ ...cameraFor(pose, box, W, H), phone: pose.phone, handset: pose.handset });
      // The diagram's newest node lights its 3D part, and node 4 points at the left cup (SP-4.2,
      // SP-4.3). Only while the signal-flow beat is pinned beside the TTY.
      const flowOn = pinnedRef.current && beatAt(pos) === 'flow';
      const lit = flowOn ? flowLit(pos) : 0;
      scene.setHighlight(FLOW_PARTS[lit] ?? []);
      placePointer(flowOn && lit >= 4);
      // The handset leaving and landing sounds as on /device, the landing as a soft seat (only with
      // Sound on: the player is disabled until then, SF-2.4).
      const h = pose.handset;
      if (lastHandset !== null) {
        if ((lastHandset < 0.04 && h >= 0.04) || (lastHandset > 0.96 && h <= 0.96)) sounds.play('handsetUp', { gain: 0.7 });
        if ((lastHandset < 0.98 && h >= 0.98) || (lastHandset > 0.02 && h <= 0.02)) sounds.play('handsetDown', { gain: 0.6 });
      }
      lastHandset = h;
      // Read by the browser checks (home-poses, home-reduced-motion) and handy when tuning.
      if (debug) host.dataset.box = `${Math.round(box.x + box.w / 2)},${Math.round(box.y + box.h / 2)},${Math.round(box.w)}`;
      host.dataset.pose = t < 0.5 ? a.pose : b.pose;
      host.dataset.progress = `${k + t}`;
      host.dataset.settled = settled ? 'true' : 'false';
    };
    const unsubscribe = clock.subscribe((f) => draw(f.pos, f.target, f.settled));
    // Layout changes move the slots even when the story position does not change.
    const redraw = () => draw(clock.pos, clock.target, clock.settled);
    window.addEventListener('resize', redraw);
    mq.addEventListener?.('change', redraw);
    onReadyRef.current(scene);
    if (debug) Object.assign(window, { __homeStage: scene });
    return () => {
      unsubscribe();
      window.removeEventListener('resize', redraw);
      mq.removeEventListener?.('change', redraw);
      onReadyRef.current(null);
      scene.dispose();
    };
    // The scene is built once; reduced motion is read through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Re-place the camera at once when reduced motion changes (end states, SF-3.5).
    clock.wake();
  }, [clock, reducedMotion]);

  return (
    <div className="stage" ref={hostRef} aria-hidden="true">
      <div className="stage-pointer" ref={pointerRef}>
        <i className="stage-pointer-line" />
        <i className="stage-pointer-dot" />
      </div>
    </div>
  );
}
