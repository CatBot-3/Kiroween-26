// React wrapper for the 3D TTY scene (tty-3d T3-2). The canvas is decorative for assistive tech:
// the wrapper is a labelled, focusable group, and the page carries the same information as text.
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { TtyScene, type Pick } from './scene.ts';
import type { PartId } from './model.ts';
import { PART_NAME } from './parts.ts';
import type { DeviceSounds } from './sfx.ts';

export interface Device3DProps {
  sounds: DeviceSounds;
  reducedMotion: boolean;
  /** Show a label at every part; otherwise only at the focused part. */
  labels: boolean;
  focus: PartId | null;
  label: string;
  describedBy?: string;
  className?: string;
  /** Keep the drawing buffer for screenshots (tour and debug only). */
  preserveDrawingBuffer?: boolean;
  onReady(scene: TtyScene | null): void;
  onPick(p: Pick): void;
  /** A printable character or newline typed while the 3D view has focus. */
  onType(ch: string): void;
}

const LABELLED: PartId[] = ['cups', 'display', 'printer', 'lights', 'rocker', 'keyboard', 'gaSk', 'phone', 'handset'];

export function Device3D(props: Device3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TtyScene | null>(null);
  const labelRefs = useRef(new Map<PartId, HTMLSpanElement>());
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const placeLabels = () => {
      const s = sceneRef.current;
      if (!s) return;
      const p = propsRef.current;
      for (const [id, el] of labelRefs.current) {
        const show = p.labels || p.focus === id;
        const a = s.model.anchors[id];
        const pos = s.project(a);
        const visible = show && pos.visible;
        el.style.display = visible ? '' : 'none';
        if (visible) el.style.transform = `translate(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    };
    const scene = new TtyScene(host, {
      reducedMotion: propsRef.current.reducedMotion,
      sounds: propsRef.current.sounds,
      preserveDrawingBuffer: propsRef.current.preserveDrawingBuffer,
      onPick: (p) => propsRef.current.onPick(p),
      onFrame: placeLabels,
    });
    sceneRef.current = scene;
    propsRef.current.onReady(scene);
    return () => {
      propsRef.current.onReady(null);
      sceneRef.current = null;
      scene.dispose();
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setReducedMotion(props.reducedMotion);
  }, [props.reducedMotion]);

  useEffect(() => {
    // Labels move only when the scene renders; force one render after toggling them.
    sceneRef.current?.orbit(0, 0);
  }, [props.labels, props.focus]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = sceneRef.current;
    if (!s || e.ctrlKey || e.metaKey || e.altKey) return;
    const turn = 0.12;
    const handled = (() => {
      switch (e.key) {
        case 'ArrowLeft':
          s.orbit(-turn, 0);
          return true;
        case 'ArrowRight':
          s.orbit(turn, 0);
          return true;
        case 'ArrowUp':
          s.orbit(0, -turn * 0.7);
          return true;
        case 'ArrowDown':
          s.orbit(0, turn * 0.7);
          return true;
        case 'PageUp':
          s.zoom(0.85);
          return true;
        case 'PageDown':
          s.zoom(1.18);
          return true;
        case 'Home':
          void s.view('hero');
          return true;
        case 'Enter':
          propsRef.current.onType('\n');
          return true;
        default:
          if (e.key.length === 1) {
            propsRef.current.onType(e.key);
            return true;
          }
          return false;
      }
    })();
    if (handled) e.preventDefault();
  };

  return (
    <div
      className={`device3d ${props.className ?? ''}`}
      role="group"
      aria-label={props.label}
      aria-describedby={props.describedBy}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className="device3d-canvas" ref={hostRef} />
      <div className="device3d-labels" aria-hidden="true">
        {LABELLED.map((id) => (
          <span
            key={id}
            className={`device3d-label${props.focus === id ? ' focus' : ''}`}
            style={{ display: 'none' }}
            ref={(el) => {
              if (el) labelRefs.current.set(id, el);
              else labelRefs.current.delete(id);
            }}
          >
            {PART_NAME[id]}
          </span>
        ))}
      </div>
    </div>
  );
}
