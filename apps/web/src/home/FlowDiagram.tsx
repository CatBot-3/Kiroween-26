// Section 1's signal-flow diagram (site-flow SF-4), after the owner's sketch: nodes joined by
// wires, from the text you type to the sound on the line. Playing the sound wave sends the real
// tones and highlights the code on the line in every node, and on the 3D TTY when it is loaded.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import type { TtyScene } from '../device/scene.ts';
import { KEY_DOWN } from '../device/layout.ts';
import { buildFlow, codeAt, sentText, type Flow, type FlowCode } from './flow.ts';
import { TonePlayer } from './tones.ts';
import { homeSound } from './sound.tsx';
import type { VisualMux } from './visual.ts';

export interface FlowPlayer {
  /** Play the current text. `audible` false runs the same highlights and keys on a silent clock. */
  play(audible: boolean): void;
  /** Show the end state at once (reduced motion): the text on the 3D display, nothing moving. */
  settle(): void;
  readonly playing: boolean;
}

const show = (s: string) => (s === ' ' ? '␣' : s);
const nameOf = (c: FlowCode) => (c.kind === 'LTRS' ? 'letters shift' : c.kind === 'FIGS' ? 'figures shift' : c.label === ' ' ? 'space' : c.label === 'CR' ? 'carriage return' : c.label === 'LF' ? 'line feed' : c.label);

const reducedMotion = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false);

/** The wave view is this many codes wide: three or four characters fill it (site-polish SP-4.4). */
export const VIEW_CODES = 3.5;
/** The playhead stays this far into the view while the wave scrolls under it (in codes). */
const HEAD_AT = 1.4;
/** One code (start bit, 5 data bits, 2 stop bits) in wave units. */
const CODE_W = 160;
const BIT_W = CODE_W / 8;
const WAVE_H = 56;

/** The bits of one code in sending order: start (space), 5 data bits, two stop bits (mark). */
const frameBits = (c: FlowCode) => [0, ...c.bits, 1, 1];

/**
 * The burst as two paths, one for mark bits (1400 Hz) and one for space bits (1800 Hz), so each
 * can have its own colour; the shapes differ too: space has more, narrower cycles than mark (in
 * the real ratio 9:7, drawn at 1 cycle per 1000 Hz). The phase runs on across bits, as in the
 * continuous-phase signal.
 */
function wavePaths(flow: Flow): { mark: string; space: string } {
  const mid = WAVE_H / 2;
  const amp = WAVE_H * 0.4;
  let mark = '';
  let space = '';
  let phase = 0;
  flow.codes.forEach((c, ci) => {
    frameBits(c).forEach((b, bi) => {
      const x0 = ci * CODE_W + bi * BIT_W;
      const cycles = b ? 1.4 : 1.8;
      const steps = 24;
      let d = `M${x0.toFixed(1)} ${(mid - amp * Math.sin(phase)).toFixed(2)}`;
      for (let s = 1; s <= steps; s++) {
        const y = mid - amp * Math.sin(phase + (2 * Math.PI * cycles * s) / steps);
        d += ` L${(x0 + (BIT_W * s) / steps).toFixed(1)} ${y.toFixed(2)}`;
      }
      phase += 2 * Math.PI * cycles;
      if (b) mark += d;
      else space += d;
    });
  });
  return { mark, space };
}

/** Where the view and the playhead are when `x` codes have been sent: the view's offset and the head's place in it (codes). */
export function waveView(x: number, codes: number): { offset: number; head: number } {
  const offset = Math.min(Math.max(0, codes - VIEW_CODES), Math.max(0, x - HEAD_AT));
  return { offset, head: Math.min(VIEW_CODES, Math.max(0, x - offset)) };
}

function NodeHead({ id, n, title, sub }: { id: string; n: number; title: string; sub?: ReactNode }) {
  return (
    <div className="node-head">
      <span className="node-port in" aria-hidden="true" />
      <span className="node-n" aria-hidden="true">
        {n}
      </span>
      <h3 id={id}>{title}</h3>
      {sub && <span className="node-sub">{sub}</span>}
      <span className="node-port out" aria-hidden="true" />
    </div>
  );
}

/** `anchor`: a story anchor (site-flow SF-3.4) placed on the wire, between two nodes. */
function Wire({ live, anchor }: { live: boolean; anchor?: string }) {
  return (
    <div className={`flow-wire${live ? ' live' : ''}`} data-anchor={anchor} aria-hidden="true">
      <span className="wire-line" />
    </div>
  );
}

export interface FlowDiagramProps {
  scene: TtyScene | null;
  mux: VisualMux;
  /** The diagram's wires carry the story anchors (phone, cups, flow) when the page flows; in pinned mode markers do. */
  anchors?: boolean;
}

/** A key reaches the bottom of its travel this long after it is pressed: the display shows the character then (SP-3.6). */
const KEY_BOTTOM_MS = KEY_DOWN * 1000;

export const FlowDiagram = forwardRef<FlowPlayer, FlowDiagramProps>(function FlowDiagram({ scene, mux, anchors = true }, ref) {
  const [text, setText] = useState('HELLO GA');
  const flow = useMemo(() => buildFlow(text), [text]);
  const [active, setActive] = useState(-1);
  const [state, setState] = useState<'idle' | 'playing' | 'sent'>('idle');
  const [error, setError] = useState('');
  const tones = useMemo(() => new TonePlayer(), []);
  const run = useRef<{ cancel(): void } | null>(null);
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => () => tones.close(), [tones]);
  useEffect(() => homeSound.onUnlock(() => tones.unlock()), [tones]);

  // The zoomed wave's track and playhead move by transform, set here every frame (SP-4.4).
  const trackRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLSpanElement>(null);
  const moveHead = useCallback((x: number, codes: number) => {
    const { offset, head } = waveView(x, codes);
    if (trackRef.current) trackRef.current.style.transform = `translateX(${(-offset / Math.max(1, codes)) * 100}%)`;
    if (headRef.current) headRef.current.style.transform = `translateX(${(head / VIEW_CODES) * 100}%)`;
  }, []);

  const stop = useCallback(() => {
    run.current?.cancel();
    run.current = null;
    setActive(-1);
  }, []);

  const play = useCallback(
    async (audible: boolean) => {
      stop();
      const f = flowRef.current;
      if (!f.codes.length) return;
      setError('');
      let cancelled = false;
      let raf = 0;
      run.current = {
        cancel: () => {
          cancelled = true;
          cancelAnimationFrame(raf);
          tones.stop();
        },
      };
      let clock: () => number;
      if (audible) {
        try {
          clock = (await tones.play(f.codes.map((c) => c.code))).now;
        } catch (err) {
          setError(`The tones could not play: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
      } else {
        const t0 = performance.now() + 60;
        clock = () => (performance.now() - t0) / 1000;
      }
      if (cancelled) return;
      setState('playing');
      let last = -1;
      let shown = 0;
      const pressedAt: number[] = [];
      mux.setFlow({ powered: true, display: '', signal: true, tx: true, rx: false, ring: false }, true);
      const tick = () => {
        if (cancelled) return;
        const t = clock();
        const i = codeAt(f, t);
        // One step per frame, so no code is skipped even if a frame comes late.
        const target = i >= 0 ? i : t >= f.duration ? f.codes.length - 1 : last;
        const next = Math.min(target, last + 1);
        const now = performance.now();
        if (next > last) {
          last = next;
          pressedAt[next] = now;
          setActive(next);
          const c = f.codes[next];
          if (c.kind === 'char' && c.label !== 'LF') sceneRef.current?.pressChar(c.label === 'CR' ? '\n' : c.label, { hold: 0.08 });
        }
        // The display shows a character when its key reaches the bottom (SP-3.6).
        let upTo = shown;
        while (upTo <= last && now - pressedAt[upTo] >= KEY_BOTTOM_MS) upTo++;
        if (upTo > shown) {
          shown = upTo;
          mux.setFlow({ powered: true, display: sentText(f, shown), signal: true, tx: true, rx: false, ring: false }, true);
        }
        // The playhead follows the audio clock; with reduced motion it steps one code at a time.
        const sentCodes = (t - f.codes[0].start) / f.perCode;
        moveHead(reducedMotion() ? Math.max(0, last) + 0.5 : Math.min(f.codes.length, Math.max(0, sentCodes)), f.codes.length);
        if (t >= f.duration && last >= f.codes.length - 1 && shown >= f.codes.length) {
          run.current = null;
          setActive(-1);
          setState('sent');
          mux.setFlow({ powered: true, display: sentText(f, f.codes.length), signal: false, tx: false, rx: false, ring: false }, false);
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    [mux, stop, tones, moveHead],
  );

  const settle = useCallback(() => {
    const f = flowRef.current;
    mux.setFlow({ powered: true, display: sentText(f, f.codes.length), signal: false, tx: false, rx: false, ring: false }, false);
  }, [mux]);

  useImperativeHandle(ref, () => ({ play: (audible) => void play(audible), settle, playing: state === 'playing' }), [play, settle, state]);

  const onText = (v: string) => {
    stop();
    setState('idle');
    setText(v);
  };
  // A new text starts the wave and the playhead from the beginning.
  useEffect(() => moveHead(0, flow.codes.length), [flow, moveHead]);
  const onPlay = () => {
    homeSound.request();
    void play(true);
  };

  const act = active >= 0 ? flow.codes[active] : null;
  const actChar = act ? act.char : -1;
  const frame = act ?? flow.codes.find((c) => c.kind === 'char') ?? null;
  const playing = state === 'playing';
  const paths = useMemo(() => wavePaths(flow), [flow]);
  const n = flow.codes.length;
  const trackW = Math.max(1, n) * CODE_W;
  const sent = flow.chars.map((c) => c.sent).join('');
  const status =
    error ||
    (playing
      ? `Playing ${sent.trim() || 'the text'}: ${flow.codes.length} codes, ${flow.duration.toFixed(1)} s.`
      : state === 'sent'
        ? `Sent ${sent.trim()}. Press the wave to play it again.`
        : flow.codes.length
          ? `${flow.codes.length} codes, ${flow.duration.toFixed(1)} s of tones.`
          : 'Type something to send.');

  return (
    <figure className="flow" data-playing={playing || undefined} aria-labelledby="flow-title">
      <figcaption id="flow-title" className="flow-title">
        From a key press to the phone line
      </figcaption>

      <section className="flow-node node-text" aria-labelledby="node-text-h">
        <NodeHead
          id="node-text-h"
          n={1}
          title="Text"
          sub={
            <label className="flow-label" htmlFor="flow-text">
              Text to send (edit it)
            </label>
          }
        />
        <div className="text-row">
          <input
            id="flow-text"
            className="flow-input mono"
            type="text"
            value={text}
            maxLength={32}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
            onChange={(e) => onText(e.target.value)}
          />
          <div className="flow-chars mono" aria-hidden="true">
            {flow.chars.map((c, i) => (
              <span key={i} className={`flow-char${c.sent ? '' : ' dropped'}${i === actChar ? ' is-active' : ''}`}>
                {show(c.sent || c.ch)}
              </span>
            ))}
          </div>
        </div>
        {flow.dropped.length > 0 && (
          <p className="flow-dropped">
            <span aria-hidden="true">⊘ </span>Not sent, no TTY code: {flow.dropped.map((d) => `“${d}”`).join(', ')}. Lower case is sent as capitals.
          </p>
        )}
      </section>
      <Wire live={playing} anchor={anchors ? 'phone' : undefined} />

      <section className="flow-node node-baudot" aria-labelledby="node-baudot-h">
        <NodeHead id="node-baudot-h" n={2} title="Baudot" sub="5 bits per character" />
                <ol className="baudot-cells mono" aria-label="Baudot codes, in sending order">
          {flow.chars.map((c, ci) =>
            c.sent ? (
              c.codes.map((k) => {
                const code = flow.codes[k];
                const shift = code.kind !== 'char';
                return (
                  <li key={k} className={`cell${shift ? ' shift' : ''}${k === active ? ' is-active' : ''}`} aria-current={k === active ? 'true' : undefined}>
                    <span className="cell-label">{shift ? code.kind : show(code.label)}</span>
                    <span className="cell-dots" aria-hidden="true">
                      {code.bits.map((b, i) => (
                        <i key={i} className={b ? 'on' : ''} />
                      ))}
                    </span>
                    <span className="cell-bits">{code.bits.join('')}</span>
                    <span className="sr-only">{`: ${nameOf(code)}`}</span>
                  </li>
                );
              })
            ) : (
              <li key={`x${ci}`} className="cell none">
                <span className="cell-label">{c.ch}</span>
                <span className="cell-bits">no code</span>
                <span className="sr-only">: not sent</span>
              </li>
            ),
          )}
        </ol>
        <p className="flow-note">LTRS and FIGS are shifts: they switch the other TTY between letters and figures.</p>
      </section>
      <Wire live={playing} />

      <section className="flow-node node-tones" aria-labelledby="node-tones-h">
        <NodeHead id="node-tones-h" n={3} title="Tones" sub="two frequencies" />
                <dl className="tone-specs">
          <div>
            <dt>Mark, bit 1</dt>
            <dd>1400 Hz</dd>
          </div>
          <div>
            <dt>Space, bit 0</dt>
            <dd>1800 Hz</dd>
          </div>
          <div>
            <dt>Speed</dt>
            <dd>45.45 baud, 22 ms a bit</dd>
          </div>
          <div>
            <dt>A character</dt>
            <dd>176 ms, about 6 a second</dd>
          </div>
        </dl>
        {frame && (
          <div className="tone-frame mono" role="img" aria-label={`Frame for ${nameOf(frame)}: start bit, then ${frame.bits.join(' ')}, then two stop bits`}>
            {[0, ...frame.bits, 1, 1].map((b, i) => (
              <span key={i} className={`bit${b ? ' mark' : ' space'}${i === 0 ? ' start' : i > 5 ? ' stop' : ''}`}>
                <b>{i === 0 ? 'start' : i > 5 ? 'stop' : `bit ${i}`}</b>
                <span>{b ? '1400' : '1800'}</span>
              </span>
            ))}
          </div>
        )}
      </section>
      {/* The handset lands in the cups when this wire reaches the middle of the window, so the
          Tones node above it is still in full view below the bar (site-polish SP-1.6). */}
      <Wire live={playing} anchor={anchors ? 'cups' : undefined} />

      <section className="flow-node node-cups" aria-labelledby="node-cups-h">
        {/* No drawing (site-polish SP-4.3): beside the 3D TTY its left cup is lit and a line points
            at it; elsewhere the sentence says where the speaker is. */}
        <NodeHead
          id="node-cups-h"
          n={4}
          title="Cups and handset"
          sub={
            <>
              <span className="sub-default">sound, not wires</span>
              <span className="cups-hint" aria-hidden="true">
                ◀ the left cup, lit on the TTY
              </span>
            </>
          }
        />
        <div className="cups-row">
          <p>The TTY&apos;s speaker, in the left cup, plays the tones into the handset&apos;s mouthpiece. The phone line carries them like a voice.</p>
        </div>
      </section>
      <Wire live={playing} anchor={anchors ? 'flow' : undefined} />

      <section className="flow-node node-wave" aria-labelledby="node-wave-h">
        <NodeHead id="node-wave-h" n={5} title="Sound wave" sub="press to hear it" />
        <button type="button" className="wave-button" onClick={onPlay} disabled={!flow.codes.length} aria-describedby="flow-status">
          {/* Zoomed (SP-4.4): three or four characters fill the view, each labelled above its 8
              bits, mark and space in their own colours and shapes, and a playhead that moves with
              the audio while the wave scrolls under it. */}
          <span className="wave-view" aria-hidden="true">
            <span className="wave-track" ref={trackRef} style={{ width: `${(Math.max(1, n) / VIEW_CODES) * 100}%` }}>
              <span className="wave-chars mono">
                {flow.codes.map((c, i) => (
                  <span key={i} className={`wave-char${c.kind !== 'char' ? ' shift' : ''}${i === active ? ' is-now' : ''}`} style={{ width: `${100 / Math.max(1, n)}%` }}>
                    {c.kind !== 'char' ? c.kind : show(c.label)}
                  </span>
                ))}
              </span>
              <svg className="wave" viewBox={`0 0 ${trackW} ${WAVE_H}`} preserveAspectRatio="none">
                {act && <rect className="wave-now" x={active * CODE_W} y="0" width={CODE_W} height={WAVE_H} />}
                {flow.codes.map((_, i) => i > 0 && <line key={i} className="wave-sep" x1={i * CODE_W} x2={i * CODE_W} y1="0" y2={WAVE_H} />)}
                <path className="wave-space" d={paths.space || `M0 ${WAVE_H / 2} H${trackW}`} />
                <path className="wave-mark" d={paths.mark} />
              </svg>
              <span className="wave-bits mono">
                {flow.codes.map((c, i) => (
                  <span key={i} className="wave-code" style={{ width: `${100 / Math.max(1, n)}%` }}>
                    {frameBits(c).map((b, j) => (
                      <span key={j} className={b ? 'mark' : 'space'}>
                        {b}
                      </span>
                    ))}
                  </span>
                ))}
              </span>
            </span>
            <span className="wave-head" ref={headRef}>
              <i />
            </span>
          </span>
          <span className="wave-legend" aria-hidden="true">
            <span className="mark">1 mark, 1400 Hz</span>
            <span className="space">0 space, 1800 Hz</span>
          </span>
          <span className="wave-label">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
              <path d="M7 5v14l12-7z" fill="currentColor" />
            </svg>
            {playing ? 'Playing the tones' : 'Play the tones'}
          </span>
        </button>
        <p id="flow-status" className="flow-status" role="status" aria-live="polite">
          {status}
        </p>
      </section>
    </figure>
  );
});
