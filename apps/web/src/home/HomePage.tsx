// Route /: the scroll story (site-flow SF-1). Every word is HTML in reading order; the 3D stage
// (loaded later, after the hero has painted) only decorates it and becomes the simulator.
// site-polish SP-3: one damped StoryClock drives the stage and the beats. On wide screens with
// motion each beat's text sits in a pinned frame and scrolling moves its timeline; elsewhere the
// page flows as a normal document.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type RefObject } from 'react';
import { Link } from '../app/router.tsx';
import { useSettings } from '../app/settings.tsx';
import { DeviceSounds } from '../device/sfx.ts';
import type { TtyScene } from '../device/scene.ts';
import { homeSound, SoundToggle, useHomeSound } from './sound.tsx';
import { anchorFor, hasWebGL, useMedia, usePrefersReducedMotion } from './env.ts';
import { beatAt, flowLit, KEYFRAMES, KF, POSES, storyAt, type AnchorName, type BeatName, type PoseName } from './story.ts';
import { StoryClock } from './storyClock.ts';
import type { StageProps } from './Stage.tsx';
// The simulator brings the line engine; it loads in its own chunk so other routes do not pay for it.
const Simulator = lazy(() => import('./Simulator.tsx').then((m) => ({ default: m.Simulator })));
import { FlowDiagram, type FlowPlayer } from './FlowDiagram.tsx';
import { VisualMux } from './visual.ts';
import { UseCases } from './UseCases.tsx';
import './home.css';

/** Pinned beats need room for the signal-flow diagram beside the TTY (SP-3.2). */
const PIN_QUERY = '(min-width: 1200px) and (min-height: 800px)';
const NARROW_QUERY = '(max-width: 759px)';

/**
 * Pinned mode: where each anchor sits, in window heights of scrolling after the pair's top meets
 * the bar. The left pair stays pinned until `leave-end`, the right one until `project-end`.
 */
const PIN_LEFT: Partial<Record<AnchorName, number>> = { phone: 0.85, cups: 1.7, flow: 3.0, leave: 3.6, 'leave-end': 4.15 };
const PIN_RIGHT_END = 1.8;
/** Where keyboard focus inside a hidden beat scrolls to. */
const BEAT_ANCHOR: Record<BeatName, AnchorName> = { intro: 'tty', flow: 'flow', why: 'leave', project: 'project' };

/** Box the 3D TTY is drawn in; without WebGL it holds a still of the pose (SF-3.6). */
function Slot({ name, still, anchor, markers }: { name: string; still: PoseName | null; anchor?: string; markers?: string[] }) {
  return (
    <div className="slot" data-slot={name} data-anchor={anchor} aria-hidden="true">
      {markers?.map((m, i) => (
        <span key={m} className="slot-marker" data-anchor-narrow={m} style={{ top: `${((i + 1) / (markers.length + 1)) * 100}%` }} />
      ))}
      {still && <img className="slot-still" src={`/home/${still}.webp`} alt="" loading="lazy" decoding="async" />}
    </div>
  );
}

/** A story anchor in a pinned pair, `x` window heights of scrolling after the pair pins. */
function Mark({ name, x }: { name: AnchorName; x: number }) {
  return <span className="pin-mark" data-anchor={name} aria-hidden="true" style={{ top: `calc(50vh - var(--bar-h) + ${x * 100}vh)` }} />;
}

const SOURCES = {
  gallaudet: 'https://tap.gallaudet.edu/Presentations/Disability%20Access%20Issues_files/textonly/slide8.html',
  fcc: 'https://www.govinfo.gov/content/pkg/FR-2026-01-02/pdf/2025-24210.pdf',
  ise: 'https://www.isemag.com/industry-trends-and-research/article/55332857/fcc-moves-to-transition-from-analog-to-ip-based-relay-services-for-enhanced-accessibility',
};

export { USE_CASES } from './caseScripts.ts';

function Hero({ still }: { still: boolean }) {
  return (
    <section className="home-hero" aria-labelledby="home-title">
      <div className="hero-stage">
        {/* The top bar is transparent until this line reaches it (site-polish SP-1.5). */}
        <span className="hero-top" aria-hidden="true" />
        {/* One layer (site-polish SP-4.1): the title is behind the canvas and the TTY covers the
            lower third of its letters; the shadow between them is drawn on the letters. */}
        <h1 id="home-title" className="hero-title">
          GhostLine
        </h1>
        <span className="hero-shadow" aria-hidden="true" />
        <Slot name="hero" still={still ? 'hero' : null} />
      </div>
      <p className="hero-lede">Hear and answer a TTY text-telephone call by voice, in your web browser.</p>
      {/* The TTY rides up with the title until here, then flies to section 1. */}
      <span className="hero-end" data-anchor="hero" aria-hidden="true" />
      <div className="hero-actions">
        <SoundToggle />
        <a className="scroll-hint" href="#what-is-a-tty">
          <span>See how a TTY works</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22">
            <path d="M12 4v15M5 12l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>
    </section>
  );
}

function WhatIsATty({ scene, mux, flowRef, pinned }: { scene: TtyScene | null; mux: VisualMux; flowRef: RefObject<FlowPlayer | null>; pinned: boolean }) {
  return (
    <section id="what-is-a-tty" className="home-section home-tty" aria-labelledby="tty-title">
      <div className="home-copy beat" data-beat="intro">
        <h2 id="tty-title">What is a TTY?</h2>
        <p>
          A TTY, or text telephone, lets Deaf, hard-of-hearing and DeafBlind people make phone calls by typing. The handset of
          an ordinary phone rests in two rubber cups on top of it.
        </p>
        <p>
          Every key press leaves the TTY&apos;s speaker as a short burst of two tones and travels down the phone line like a
          voice. A TTY at the other end turns the tones back into letters. Anyone else hears chirps.
        </p>
      </div>
      <div className="beat beat-flow" data-beat="flow">
        <FlowDiagram ref={flowRef} scene={scene} mux={mux} anchors={!pinned} />
      </div>
    </section>
  );
}

function WhyItMatters({ pinned }: { pinned: boolean }) {
  return (
    <section className="home-section home-why" aria-labelledby="why-title">
      <div className="home-copy beat" data-beat="why">
        <h2 id="why-title" data-anchor={pinned ? undefined : 'leave'}>
          Why it still matters
        </h2>
        <p>
          The people still on a TTY in 2026 are mostly the ones the internet did not reach: there is no other service where
          they live, it costs too much, or a simple device is what works for them (<a href={SOURCES.gallaudet}>Gallaudet TAP</a>).
        </p>
        <p>Almost no one they call has a TTY. Without one, the person who picks up hears only chirps.</p>
        <p>
          In November 2025 the FCC proposed ending TTY relay mandates (<a href={SOURCES.fcc}>Federal Register</a>,{' '}
          <a href={SOURCES.ise}>ISE Magazine</a>).
        </p>
      </div>
      {!pinned && <span className="section-end" data-anchor="leave-end" aria-hidden="true" />}
    </section>
  );
}

function WhatThisIs({ reducedMotion, track }: { reducedMotion: boolean; track: { el: HTMLElement | null; step: number } | null }) {
  return (
    <section className="home-section home-project" aria-labelledby="project-title">
      <div className="beat" data-beat="project">
        <div className="home-copy">
          <h2 id="project-title">What this project is</h2>
          <p>
            GhostLine is a TTY modem in a web page. It hears and sends TTY tones through an ordinary speaker and microphone, so
            a call from a TTY can be answered where there is no TTY.
          </p>
        </div>
        <UseCases reducedMotion={reducedMotion} track={track} />
      </div>
    </section>
  );
}

function TryIt({ scene, sounds, gl, mux }: { scene: TtyScene | null; sounds: DeviceSounds; gl: boolean; mux: VisualMux }) {
  return (
    <section id="try" className="home-section home-try" aria-labelledby="try-title">
      <span className="try-marker" data-anchor="try" aria-hidden="true" />
      <h2 id="try-title" className="try-title">
        Try this project
      </h2>
      <div className="try-grid">
        <div className="try-intro">
          <h3>No TTY? Try the web simulator</h3>
          <p>
            This TTY works: press its keys, or select it and type, and each letter goes out as real TTY tones. Or let a
            simulated call come in. More on the <Link href="/device">3D TTY</Link> and the <Link href="/tty">virtual TTY</Link>{' '}
            pages.
          </p>
        </div>
        <Suspense fallback={<div className="simulator"><div className="slot sim-area" data-slot="try" aria-hidden="true" /></div>}>
          <Simulator scene={scene} sounds={sounds} gl={gl} mux={mux} />
        </Suspense>
        <div className="try-side">
          <div className="try-buttons">
            <Link className="button" href="/live">
              Answer a TTY call by voice
            </Link>
            <Link className="button" href="/medium?mode=attendant">
              Let an AI answer
            </Link>
          </div>
          <div className="try-path try-have">
            <h3>Have a TTY?</h3>
            <p className="try-number">
              Call <a href="tel:+15102880375">(510) 288-0375</a> from your TTY.
            </p>
            <ul>
              <li>An AI demo front desk for a fictional clinic answers, not a person.</li>
              <li>It is not a relay service.</li>
              <li>For emergencies, call 911 directly from your TTY.</li>
            </ul>
            <p>Callers who use a voice phone hear only TTY tones.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

const isPose = (x: string | null): x is PoseName => !!x && x in POSES;
const CUPS = KF('cups');
const LEAVE = KF('leave');

/** Scroll so an anchor's centre is at the middle of the window (keyboard focus in a hidden beat). */
function scrollToAnchor(name: AnchorName): void {
  const el = document.querySelector(`[data-anchor="${name}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  window.scrollTo({ top: Math.round(window.scrollY + r.top + r.height / 2 - window.innerHeight / 2 + 2), behavior: 'auto' });
}

export function HomePage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const shotParam = params.get('shot');
  const shot = isPose(shotParam) ? shotParam : null;
  const debug = params.has('debug');
  const [gl] = useState(hasWebGL);
  const reducedMotion = usePrefersReducedMotion();
  const { settings } = useSettings();
  const pinned = useMedia(PIN_QUERY) && !reducedMotion && settings.size === 's' && !shot;
  const narrow = useMedia(NARROW_QUERY);
  // One player for every device sound on the page; it makes no audio context until it plays (SF-2.1).
  const sounds = useMemo(() => {
    const s = new DeviceSounds();
    s.enabled = false;
    return s;
  }, []);
  const soundOn = useHomeSound();
  const [StageView, setStageView] = useState<ComponentType<StageProps> | null>(null);
  const [scene, setScene] = useState<TtyScene | null>(null);
  const mux = useMemo(() => new VisualMux(), []);
  const flowRef = useRef<FlowPlayer>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [caseTrack, setCaseTrack] = useState<HTMLElement | null>(null);
  useEffect(() => mux.attach(scene), [mux, scene]);

  // The story position (SP-3.1): anchors measured as in site-flow, damped by the clock.
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;
  const clock = useMemo(
    () =>
      new StoryClock(
        () => {
          const H = window.innerHeight;
          const d = KEYFRAMES.map((k) => {
            const el = anchorFor(k.anchor, narrowRef.current);
            if (!el) return Number.POSITIVE_INFINITY;
            const r = el.getBoundingClientRect();
            return (r.top + r.height / 2 - H / 2) / H;
          });
          const { k, t } = storyAt(d, reducedRef.current);
          return k + t;
        },
        () => reducedRef.current,
      ),
    [],
  );
  useEffect(() => {
    const wake = clock.wake;
    window.addEventListener('scroll', wake, { passive: true });
    window.addEventListener('resize', wake);
    // Layout changes (fonts, text size, content) move the anchors.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(wake);
    ro?.observe(document.body);
    wake();
    return () => {
      window.removeEventListener('scroll', wake);
      window.removeEventListener('resize', wake);
      ro?.disconnect();
      clock.stop();
    };
  }, [clock]);
  useEffect(() => clock.wake(), [clock, pinned, narrow, reducedMotion]);

  // Section 1: once the handset is in the cups, the TTY types the diagram's word, in step with the
  // diagram (SF-3.4, SF-4.4); with sound only if Sound is on (SF-2.4); with reduced motion the
  // word is simply on the display (SF-3.5). Both the shown and the target position must be in
  // section 1, so a jump past it (a link to #try) types nothing.
  const typed = useRef(false);
  useEffect(
    () =>
      clock.subscribe(({ pos, target }) => {
        const k = Math.floor(pos + 1e-9);
        const kt = Math.floor(target + 1e-9);
        // Re-armed when the handset leaves the cups again (scrolling back up).
        if (k < CUPS && kt < CUPS) typed.current = false;
        if (typed.current || k < CUPS || k >= LEAVE || kt < CUPS || kt >= LEAVE) return;
        typed.current = true;
        if (reducedRef.current) flowRef.current?.settle();
        else flowRef.current?.play(homeSound.on);
      }),
    [clock],
  );

  // Pinned beats (SP-3.2, SP-3.4): the beat of the shown position is on; the others leave first.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const beats = [...root.querySelectorAll<HTMLElement>('[data-beat]')];
    const nodes = [...root.querySelectorAll<HTMLElement>('.flow-node')];
    const wires = [...root.querySelectorAll<HTMLElement>('.flow-wire')];
    const flag = (el: HTMLElement, name: string, on: boolean) => {
      if (on && el.dataset[name] !== 'true') el.dataset[name] = 'true';
      else if (!on && name in el.dataset) delete el.dataset[name];
    };
    const set = (el: HTMLElement, name: string, v: string) => {
      if (el.dataset[name] !== v) el.dataset[name] = v;
    };
    if (!pinned) {
      for (const el of [...beats, ...nodes, ...wires]) {
        delete el.dataset.on;
        delete el.dataset.lit;
        delete el.dataset.current;
      }
      delete root.dataset.tryOn;
      // The hero's shadow still goes with the TTY when it takes off.
      return clock.subscribe(({ pos }) => flag(root, 'heroOn', pos < 0.03));
    }
    const last = KEYFRAMES.length - 1;
    return clock.subscribe(({ pos }) => {
      const on = beatAt(pos);
      for (const b of beats) set(b, 'on', b.dataset.beat === on ? 'true' : 'false');
      // The diagram's nodes light one at a time, each wire drawing as the node below it lights
      // (SP-4.2); the newest is the current one.
      const lit = flowLit(pos);
      nodes.forEach((n, i) => {
        set(n, 'lit', i < lit ? 'true' : 'false');
        flag(n, 'current', lit < 5 && i === lit - 1);
      });
      wires.forEach((w, i) => set(w, 'lit', i + 2 <= lit ? 'true' : 'false'));
      // The hero's text leaves as the TTY takes off; the Try section's text comes in once the
      // TTY has landed there (SP-3.4).
      flag(root, 'heroOn', pos < 0.03);
      flag(root, 'tryOn', pos > last - 0.05);
    });
  }, [clock, pinned]);

  // Keyboard focus inside a hidden beat shows it (CSS :focus-within) and scrolls to it, so the
  // TTY shows the same beat. Pointer focus never scrolls.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !pinned) return;
    let keyboard = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') keyboard = true;
    };
    const onPointer = () => {
      keyboard = false;
    };
    const onFocus = (e: FocusEvent) => {
      if (!keyboard) return;
      const beat = (e.target as Element | null)?.closest?.('[data-beat]') as HTMLElement | null;
      if (!beat || beat.dataset.on === 'true') return;
      scrollToAnchor(BEAT_ANCHOR[beat.dataset.beat as BeatName]);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    root.addEventListener('focusin', onFocus);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      root.removeEventListener('focusin', onFocus);
    };
  }, [pinned]);

  useEffect(() => {
    sounds.enabled = soundOn;
  }, [sounds, soundOn]);
  // Inside the Sound on click: a silent key sound creates the device sounds' audio context.
  useEffect(
    () =>
      homeSound.onUnlock(() => {
        sounds.enabled = true;
        sounds.play('keyUp', { gain: 0 });
      }),
    [sounds],
  );
  useEffect(() => () => sounds.close(), [sounds]);

  // The 3D stage loads after the hero has painted (SF-3.2, tty-3d T3-4.2 as amended).
  useEffect(() => {
    if (!gl) return;
    let cancelled = false;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => {
        void import('./Stage.tsx').then((m) => {
          if (!cancelled) setStageView(() => m.default);
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, [gl]);

  useEffect(() => {
    if (!shot) return;
    const html = document.documentElement;
    html.dataset.shot = shot;
    return () => {
      delete html.dataset.shot;
    };
  }, [shot]);

  const leftTrack: CSSProperties = { height: `${(PIN_LEFT['leave-end'] ?? 4) * 100}vh` };
  const rightTrack: CSSProperties = { height: `${PIN_RIGHT_END * 100}vh` };
  return (
    <div className="home" ref={rootRef} data-gl={gl ? '3d' : 'still'} data-pinned={pinned || undefined}>
      {StageView && <StageView sounds={sounds} clock={clock} reducedMotion={reducedMotion} pinned={pinned} shot={shot} debug={debug} onReady={setScene} />}
      <Hero still={!gl} />
      <div className="story-pair story-left">
        {/* Reached when the pair's top meets the bar, the moment its slot sticks. */}
        <span className="pair-marker" data-anchor="tty" aria-hidden="true" />
        {pinned && (Object.entries(PIN_LEFT) as [AnchorName, number][]).map(([name, x]) => <Mark key={name} name={name} x={x} />)}
        <div className="slot-col">
          <Slot name="tty" still={gl ? null : 'cups'} markers={['tty', 'phone', 'cups']} />
        </div>
        <div className="story-text">
          <div className="beat-frame">
            <WhatIsATty scene={scene} mux={mux} flowRef={flowRef} pinned={pinned} />
            <WhyItMatters pinned={pinned} />
          </div>
          {pinned && <div className="beat-track" style={leftTrack} aria-hidden="true" />}
        </div>
      </div>
      <div className="story-pair story-right">
        <span className="pair-marker" data-anchor="project" aria-hidden="true" />
        {pinned && <Mark name="project-end" x={PIN_RIGHT_END} />}
        <div className="story-text">
          <div className="beat-frame">
            <WhatThisIs reducedMotion={reducedMotion} track={pinned ? { el: caseTrack, step: PIN_RIGHT_END / 3 } : null} />
          </div>
          {pinned && <div className="beat-track" style={rightTrack} ref={setCaseTrack} />}
        </div>
        <div className="slot-col">
          <Slot name="project" still={gl ? null : 'project'} markers={['project']} />
        </div>
        {!pinned && <span className="pair-end" data-anchor="project-end" aria-hidden="true" />}
      </div>
      <TryIt scene={scene} sounds={sounds} gl={gl} mux={mux} />
    </div>
  );
}
