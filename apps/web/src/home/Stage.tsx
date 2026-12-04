// The home page's one WebGL canvas (site-flow SF-3). Lazy-loaded after the hero has painted; it
// shares the three.js chunk with /device. Native scroll only: a passive scroll listener schedules
// one requestAnimationFrame, which measures the anchors and slots and places the camera.
import { useEffect, useRef } from 'react';
import { TtyScene } from '../device/scene.ts';
import type { DeviceSounds } from '../device/sfx.ts';
import { cameraFor, ease, KEYFRAMES, mixBox, mixPose, POSES, storyAt, type Box, type PoseName } from './story.ts';

export interface StageProps {
  sounds: DeviceSounds;
  reducedMotion: boolean;
  /** `?shot=<pose>`: hold one pose filling the window, for the stills (device-shots.mjs --home). */
  shot: PoseName | null;
  debug: boolean;
  onReady(scene: TtyScene | null): void;
  /** Called every frame with the keyframe last passed (SF-3.4); the page starts story events from it. */
  onStory?(k: number): void;
}

/** Narrow screens time the poses by markers in the slots, which are not sticky there. */
const NARROW = '(max-width: 759px)';

function anchorFor(name: string, narrow: boolean): Element | null {
  return (narrow && document.querySelector(`[data-anchor-narrow="${name}"]`)) || document.querySelector(`[data-anchor="${name}"]`);
}

function boxOf(el: Element | null, fallback: Box): Box {
  if (!el) return fallback;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export default function Stage({ sounds, reducedMotion, shot, debug, onReady, onStory }: StageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onStoryRef = useRef(onStory);
  onStoryRef.current = onStory;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const scene = new TtyScene(host, { reducedMotion: reducedRef.current, sounds, stage: true, preserveDrawingBuffer: debug });
    const mq = window.matchMedia(NARROW);
    let raf = 0;
    let lastHandset: number | null = null;

    const frame = () => {
      raf = 0;
      const W = window.innerWidth;
      const H = window.innerHeight;
      const full: Box = { x: 0, y: 0, w: W, h: H };
      if (shot) {
        scene.setStage({ ...cameraFor(POSES[shot], { x: W * 0.04, y: H * 0.04, w: W * 0.92, h: H * 0.92 }, W, H), phone: POSES[shot].phone, handset: POSES[shot].handset });
        host.dataset.pose = shot;
        return;
      }
      const narrow = mq.matches;
      const d = KEYFRAMES.map((k) => {
        const el = anchorFor(k.anchor, narrow);
        if (!el) return Number.POSITIVE_INFINITY;
        const r = el.getBoundingClientRect();
        return (r.top + r.height / 2 - H / 2) / H;
      });
      const { k, t } = storyAt(d, reducedRef.current);
      const k2 = Math.min(k + 1, KEYFRAMES.length - 1);
      const a = KEYFRAMES[k];
      const b = KEYFRAMES[k2];
      // On narrow screens the slots are in the flow, far apart: the TTY scrolls with one slot and
      // changes to the next halfway, while both are off screen, instead of flying across the text.
      const e = narrow && a.slot !== b.slot ? (t < 0.5 ? 0 : 1) : ease(t);
      const pose = mixPose(POSES[a.pose], POSES[b.pose], e);
      const box = mixBox(boxOf(document.querySelector(`[data-slot="${a.slot}"]`), full), boxOf(document.querySelector(`[data-slot="${b.slot}"]`), full), e);
      scene.setStage({ ...cameraFor(pose, box, W, H), phone: pose.phone, handset: pose.handset });
      // The handset leaving and reaching a resting place sounds as on /device (only with Sound on:
      // the player is disabled until then, SF-2.4).
      const h = pose.handset;
      if (lastHandset !== null) {
        if ((lastHandset < 0.04 && h >= 0.04) || (lastHandset > 0.96 && h <= 0.96)) sounds.play('handsetUp');
        if ((lastHandset < 0.98 && h >= 0.98) || (lastHandset > 0.02 && h <= 0.02)) sounds.play('handsetDown', { delay: 0.05 });
      }
      lastHandset = h;
      onStoryRef.current?.(k);
      // Read by the browser checks (home-reduced-motion) and handy when tuning.
      host.dataset.pose = t < 0.5 ? a.pose : b.pose;
      host.dataset.progress = `${k + t}`;
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    mq.addEventListener?.('change', schedule);
    // Layout changes (fonts, text size, content) move the anchors.
    const ro = new ResizeObserver(schedule);
    ro.observe(document.body);
    schedule();
    onReadyRef.current(scene);
    if (debug) Object.assign(window, { __homeStage: scene });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      mq.removeEventListener?.('change', schedule);
      ro.disconnect();
      onReadyRef.current(null);
      scene.dispose();
    };
    // The scene is built once; reduced motion is read through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Re-place the camera at once when reduced motion changes (end states, SF-3.5).
    window.dispatchEvent(new Event('scroll'));
  }, [reducedMotion]);

  return <div className="stage" ref={hostRef} aria-hidden="true" />;
}
