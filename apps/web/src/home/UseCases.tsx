// Section 2 (site-flow SF-5): a window that shows one use case at a time, a 1-2-3 step control and
// the three cases. On wide screens with motion, scrolling moves through the steps; with reduced
// motion or on narrow screens the cases are a list, each window showing its last frame.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '../app/router.tsx';
import { CASE_SCRIPTS, USE_CASES, type CaseScript } from './caseScripts.ts';
import { useMedia } from './env.ts';

const TYPE_CPS = 28;
const PAUSE_MS = 700;
const HOLD_MS = 3500;

/** A small browser window drawing a conversation line by line, in a loop while `running`. */
export function CaseWindow({ script, running }: { script: CaseScript; running: boolean }) {
  // Progress: number of whole lines shown, and characters of the line being typed.
  const [shown, setShown] = useState(script.lines.length);
  const [chars, setChars] = useState(0);

  useEffect(() => {
    if (!running) {
      setShown(script.lines.length);
      setChars(0);
      return;
    }
    let cancelled = false;
    let timer = 0;
    const lines = script.lines;
    const step = (line: number, c: number) => {
      if (cancelled) return;
      if (line >= lines.length) {
        setShown(lines.length);
        setChars(0);
        timer = window.setTimeout(() => step(0, 0), HOLD_MS);
        return;
      }
      setShown(line);
      const l = lines[line];
      if (l.tty && c < l.text.length) {
        setChars(c);
        timer = window.setTimeout(() => step(line, c + 1), 1000 / TYPE_CPS);
        return;
      }
      setChars(0);
      setShown(line + 1);
      timer = window.setTimeout(() => step(line + 1, 0), PAUSE_MS);
    };
    step(0, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [script, running]);

  const typing = shown < script.lines.length ? script.lines[shown] : null;
  // A short window (site-polish SP-4.5): once the transcript is taller than the window, the newest
  // line stays in view, like a scrolling transcript.
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown, chars]);
  return (
    <div className="case-window" role="img" aria-label={script.alt}>
      <div className="case-bar" aria-hidden="true">
        <span className="case-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="case-url mono">ghostline{script.route}</span>
      </div>
      <div className="case-body" ref={bodyRef} aria-hidden="true">
        <p className="case-page">{script.page}</p>
        <ol className="case-lines">
          {script.lines.slice(0, shown).map((l, i) => (
            <li key={i} className={`case-line ${l.who}`}>
              <span className="case-who">{l.label}</span>
              <span className={l.tty ? 'mono case-tty' : 'case-text'}>{l.text}</span>
            </li>
          ))}
          {typing && typing.tty && chars > 0 && (
            <li className={`case-line ${typing.who}`}>
              <span className="case-who">{typing.label}</span>
              <span className="mono case-tty">
                {typing.text.slice(0, chars)}
                <span className="case-cursor">▌</span>
              </span>
            </li>
          )}
        </ol>
      </div>
    </div>
  );
}

/** True while the element is at least partly on screen. */
function useOnScreen(ref: React.RefObject<Element | null>): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}

function CaseText({ i, onFocus }: { i: number; onFocus?(): void }) {
  const c = USE_CASES[i];
  return (
    <>
      <h3>
        <span className="use-case-n" aria-hidden="true">
          {c.n}
        </span>
        {c.title}
      </h3>
      <p>{c.purpose}</p>
      <Link className="button try-link" href={c.href} aria-label={`Try it: ${c.tryName}`} onFocus={onFocus}>
        Try it
      </Link>
    </>
  );
}

/**
 * `track`: in the home page's pinned mode (site-polish SP-3.2) the window, steps and cases sit in
 * a pinned frame and the spacers that time the steps go into the scroll track beside it, one
 * `step` window height each, the first starting when the frame pins.
 */
export function UseCases({ reducedMotion, track = null }: { reducedMotion: boolean; track?: { el: HTMLElement | null; step: number } | null }) {
  const narrow = useMedia('(max-width: 759px)');
  const list = reducedMotion || narrow;
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const spacers = useRef<(HTMLDivElement | null)[]>([]);
  const visible = useOnScreen(windowRef);
  const trackEl = track?.el ?? null;

  // The step shown follows the spacer at the middle of the window (scroll drives it, SF-5.2).
  useEffect(() => {
    if (list || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: '-50% 0px -50% 0px' },
    );
    for (const s of spacers.current) if (s) io.observe(s);
    return () => io.disconnect();
  }, [list, trackEl]);

  const goTo = (i: number) => {
    setActive(i);
    spacers.current[i]?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  if (list) {
    return (
      <ol className="use-cases case-list">
        {USE_CASES.map((c, i) => (
          <li key={c.n} className="use-case">
            <CaseWindow script={CASE_SCRIPTS[i]} running={false} />
            <CaseText i={i} />
          </li>
        ))}
      </ol>
    );
  }

  const spacerEls = USE_CASES.map((c, i) => (
    <div
      key={c.n}
      className="case-spacer"
      data-step={i}
      aria-hidden="true"
      style={track ? { position: 'absolute', left: 0, width: '1px', top: `calc(${i * track.step * 100}vh - 50vh)`, height: `${track.step * 100}vh` } : undefined}
      ref={(el) => {
        spacers.current[i] = el;
      }}
    />
  ));

  return (
    <div className="cases" ref={rootRef}>
      <div className="cases-stage">
        <div ref={windowRef}>
          {/* Keyed by case, so a new case's window fades in after the old one has gone (SP-3.4). */}
          <CaseWindow key={active} script={CASE_SCRIPTS[active]} running={visible} />
        </div>
        <div className="case-steps" role="group" aria-label="Use cases">
          {USE_CASES.map((c, i) => (
            <button key={c.n} type="button" className="case-step" aria-current={i === active ? 'step' : undefined} aria-label={`Use case ${c.n}: ${c.title}`} onClick={() => goTo(i)}>
              {c.n}
            </button>
          ))}
          <span className="case-track" aria-hidden="true">
            <span className="case-fill" style={{ transform: `scaleX(${active / (USE_CASES.length - 1)})` }} />
          </span>
        </div>
        <ol className="use-cases case-stack">
          {USE_CASES.map((c, i) => (
            <li key={c.n} className={`use-case${i === active ? ' shown' : ''}`}>
              {/* A case that is not shown stays in the reading order; focusing its link shows it (SF-5.3). */}
              <CaseText i={i} onFocus={i === active ? undefined : () => goTo(i)} />
            </li>
          ))}
        </ol>
      </div>
      {track ? trackEl && createPortal(spacerEls, trackEl) : spacerEls}
    </div>
  );
}
