// Section 2 (site-flow SF-5): a window that shows one use case at a time, a 1-2-3 step control and
// the three cases. On wide screens with motion, scrolling moves through the steps; with reduced
// motion or on narrow screens the cases are a list, each window showing its last frame.
import { useEffect, useRef, useState } from 'react';
import { Link } from '../app/router.tsx';
import { CASE_SCRIPTS, USE_CASES, type CaseScript } from './caseScripts.ts';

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
      <div className="case-body" aria-hidden="true">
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

function useMedia(q: string): boolean {
  const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q) : null;
  const [on, setOn] = useState(() => mq?.matches ?? false);
  useEffect(() => {
    if (!mq) return;
    const f = () => setOn(mq.matches);
    mq.addEventListener?.('change', f);
    return () => mq.removeEventListener?.('change', f);
  }, [mq]);
  return on;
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

export function UseCases({ reducedMotion }: { reducedMotion: boolean }) {
  const narrow = useMedia('(max-width: 759px)');
  const list = reducedMotion || narrow;
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const spacers = useRef<(HTMLDivElement | null)[]>([]);
  const visible = useOnScreen(windowRef);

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
  }, [list]);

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

  return (
    <div className="cases" ref={rootRef}>
      <div className="cases-stage">
        <div ref={windowRef}>
          <CaseWindow script={CASE_SCRIPTS[active]} running={visible} />
        </div>
        <div className="case-steps" role="group" aria-label="Use cases">
          {USE_CASES.map((c, i) => (
            <button key={c.n} type="button" className="case-step" aria-current={i === active ? 'step' : undefined} aria-label={`Use case ${c.n}: ${c.title}`} onClick={() => goTo(i)}>
              {c.n}
            </button>
          ))}
          <span className="case-track" aria-hidden="true">
            <span className="case-fill" style={{ width: `${(active / (USE_CASES.length - 1)) * 100}%` }} />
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
      {USE_CASES.map((c, i) => (
        <div
          key={c.n}
          className="case-spacer"
          data-step={i}
          aria-hidden="true"
          ref={(el) => {
            spacers.current[i] = el;
          }}
        />
      ))}
    </div>
  );
}
