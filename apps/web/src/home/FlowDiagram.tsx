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

/** The burst as a wave: per bit a few cycles, wider for mark (1400 Hz) than for space (1800 Hz). */
function wavePath(flow: Flow, w: number, h: number): string {
  const bits: number[] = [];
  for (const c of flow.codes) bits.push(0, ...c.bits, 1, 1);
  if (!bits.length) return `M0 ${h / 2} H${w}`;
  const bw = w / bits.length;
  const mid = h / 2;
  const amp = h * 0.38;
  let d = `M0 ${mid}`;
  let phase = 0;
  bits.forEach((b, i) => {
    const cycles = b ? 1.4 : 1.8;
    const steps = 10;
    for (let s = 1; s <= steps; s++) {
      const x = i * bw + (bw * s) / steps;
      const y = mid - amp * Math.sin(phase + (2 * Math.PI * cycles * s) / steps);
      d += ` L${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    phase += 2 * Math.PI * cycles;
  });
  return d;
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
    [mux, stop, tones],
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
  const onPlay = () => {
    homeSound.request();
    void play(true);
  };

  const act = active >= 0 ? flow.codes[active] : null;
  const actChar = act ? act.char : -1;
  const frame = act ?? flow.codes.find((c) => c.kind === 'char') ?? null;
  const playing = state === 'playing';
  const W = 600;
  const H = 64;
  const path = useMemo(() => wavePath(flow, W, H), [flow]);
  const segW = flow.codes.length ? W / flow.codes.length : W;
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
        <p className="flow-note">LTRS and FIGS are shift codes: they switch the TTY at the other end between letters and figures.</p>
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
        <NodeHead id="node-cups-h" n={4} title="Cups and handset" sub="sound, not wires" />
                <div className="cups-row">
          <svg className={`cups-art${playing ? ' live' : ''}`} viewBox="0 0 220 96" aria-hidden="true">
            <path className="handset" d="M24 30 C24 6 64 2 110 2 C156 2 196 6 196 30 L178 34 C170 22 150 20 110 20 C70 20 50 22 42 34 Z" />
            <rect className="cup" x="8" y="36" width="64" height="40" rx="14" />
            <rect className="cup" x="148" y="36" width="64" height="40" rx="14" />
            <circle className="grille" cx="40" cy="56" r="11" />
            <circle className="grille" cx="180" cy="56" r="11" />
            <g className="waves">
              <path d="M40 40 q-10 -8 0 -16" />
              <path d="M30 42 q-14 -12 0 -24" />
            </g>
            <rect className="body" x="0" y="78" width="220" height="18" rx="5" />
          </svg>
          <p>The TTY&apos;s speaker, in the left cup, plays the tones into the handset&apos;s mouthpiece. The phone line carries them like a voice.</p>
        </div>
      </section>
      <Wire live={playing} anchor={anchors ? 'flow' : undefined} />

      <section className="flow-node node-wave" aria-labelledby="node-wave-h">
        <NodeHead id="node-wave-h" n={5} title="Sound wave" sub="press to hear it" />
                <button type="button" className="wave-button" onClick={onPlay} disabled={!flow.codes.length} aria-describedby="flow-status">
          <svg className="wave" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {act && <rect className="wave-now" x={active * segW} y="0" width={segW} height={H} />}
            <path d={path} />
          </svg>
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
