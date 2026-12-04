// Route /: the scroll story (site-flow SF-1). Every word is HTML in reading order; the 3D stage
// (loaded later, after the hero has painted) only decorates it and becomes the simulator.
import { useEffect, useMemo, useRef, useState, type ComponentType, type RefObject } from 'react';
import { Link } from '../app/router.tsx';
import { DeviceSounds } from '../device/sfx.ts';
import type { TtyScene } from '../device/scene.ts';
import { homeSound, SoundToggle, useHomeSound } from './sound.tsx';
import { hasWebGL, usePrefersReducedMotion } from './env.ts';
import { KEYFRAMES, POSES, type PoseName } from './story.ts';
import type { StageProps } from './Stage.tsx';
import { Simulator } from './Simulator.tsx';
import { FlowDiagram, type FlowPlayer } from './FlowDiagram.tsx';
import { VisualMux } from './visual.ts';
import './home.css';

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

const SOURCES = {
  gallaudet: 'https://tap.gallaudet.edu/Presentations/Disability%20Access%20Issues_files/textonly/slide8.html',
  fcc: 'https://www.govinfo.gov/content/pkg/FR-2026-01-02/pdf/2025-24210.pdf',
  ise: 'https://www.isemag.com/industry-trends-and-research/article/55332857/fcc-moves-to-transition-from-analog-to-ip-based-relay-services-for-enhanced-accessibility',
};

export interface UseCase {
  n: 1 | 2 | 3;
  title: string;
  purpose: string;
  href: string;
  /** Said after "Try it" to screen readers, so every link has its own name. */
  tryName: string;
}

export const USE_CASES: UseCase[] = [
  {
    n: 1,
    title: 'A TTY user calls you: answer by voice',
    purpose:
      "Put your phone on speaker next to the computer. GhostLine shows the caller's words and reads them aloud; you answer by talking, and your words go back as TTY tones. It all runs in your browser.",
    href: '/live',
    tryName: 'answer a TTY call by voice',
  },
  {
    n: 2,
    title: 'No one can answer: an AI front desk answers',
    purpose:
      "When an organization's TTY line rings and nobody who knows TTY is there, an AI can answer as its front desk. It first says it is an AI, not a person or a relay, then answers from a short profile and takes a message.",
    href: '/medium?mode=attendant',
    tryName: 'an AI front desk',
  },
  {
    n: 3,
    title: "The TTY user's own assistant runs an errand",
    purpose:
      'A TTY user asks their AI assistant to send a message to a saved contact. The assistant reads the message back in full and sends it only after the caller types Y. In the demo the recipient is simulated: no real email or text message is sent.',
    href: '/medium?mode=assistant',
    tryName: 'an errand with the AI assistant',
  },
];

function Hero({ still }: { still: boolean }) {
  return (
    <section className="home-hero" aria-labelledby="home-title">
      <div className="hero-stage">
        <h1 id="home-title" className="hero-title">
          GhostLine
        </h1>
        <Slot name="hero" still={still ? 'hero' : null} />
      </div>
      <p className="hero-lede">
        GhostLine lets you answer a TTY text-telephone call in your web browser: it reads the caller&apos;s typing aloud and
        sends your spoken reply back as TTY tones, with nothing to install.
      </p>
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

function WhatIsATty({ scene, mux, flowRef }: { scene: TtyScene | null; mux: VisualMux; flowRef: RefObject<FlowPlayer | null> }) {
  return (
    <section id="what-is-a-tty" className="home-section home-tty" aria-labelledby="tty-title">
      <div className="home-copy">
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
      <FlowDiagram ref={flowRef} scene={scene} mux={mux} />
    </section>
  );
}

function WhyItMatters() {
  return (
    <section className="home-section home-why" aria-labelledby="why-title">
      <div className="home-copy">
        <h2 id="why-title" data-anchor="leave">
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
    </section>
  );
}

function WhatThisIs() {
  return (
    <section className="home-section home-project" aria-labelledby="project-title">
      <div className="home-copy">
        <h2 id="project-title">What this project is</h2>
        <p>
          GhostLine is a TTY modem in a web page. It hears and sends TTY tones through an ordinary speaker and microphone, so
          a call from a TTY can be answered where there is no TTY.
        </p>
      </div>
      <ol className="use-cases">
        {USE_CASES.map((c) => (
          <li key={c.n} className="use-case">
            <h3>
              <span className="use-case-n" aria-hidden="true">
                {c.n}
              </span>
              {c.title}
            </h3>
            <p>{c.purpose}</p>
            <Link className="button try-link" href={c.href} aria-label={`Try it: ${c.tryName}`}>
              Try it
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TryIt({ scene, sounds, gl, mux }: { scene: TtyScene | null; sounds: DeviceSounds; gl: boolean; mux: VisualMux }) {
  return (
    <section id="try" className="home-section home-try" aria-labelledby="try-title">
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
        <Simulator scene={scene} sounds={sounds} gl={gl} mux={mux} />
        <div className="try-side">
          <div className="try-buttons">
            <Link className="button primary" href="/live">
              Answer a TTY call by voice
            </Link>
            <Link className="button" href="/medium?mode=attendant">
              Let an AI answer
            </Link>
          </div>
          <div className="try-path try-have">
            <h3>Have a TTY?</h3>
            <p>A phone number for TTY users is planned; it is not live yet.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

const isPose = (x: string | null): x is PoseName => !!x && x in POSES;
const CUPS = KEYFRAMES.findIndex((k) => k.pose === 'cups');
const LEAVE = KEYFRAMES.findIndex((k) => k.pose === 'leave');

export function HomePage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const shotParam = params.get('shot');
  const shot = isPose(shotParam) ? shotParam : null;
  const debug = params.has('debug');
  const [gl] = useState(hasWebGL);
  const reducedMotion = usePrefersReducedMotion();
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
  useEffect(() => mux.attach(scene), [mux, scene]);
  // Section 1: once the handset is in the cups, the TTY types the diagram's word, in step with the
  // diagram (SF-3.4, SF-4.4); with sound only if Sound is on (SF-2.4); with reduced motion the
  // word is simply on the display (SF-3.5).
  const typed = useRef(false);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const onStory = useMemo(
    () => (k: number) => {
      // Only while section 1 is on screen: a jump past it (a link to #try) types nothing.
      if (typed.current || k < CUPS || k > LEAVE) return;
      typed.current = true;
      if (reducedRef.current) flowRef.current?.settle();
      else flowRef.current?.play(homeSound.on);
    },
    [],
  );

  useEffect(() => {
    sounds.enabled = soundOn;
  }, [sounds, soundOn]);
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

  return (
    <div className="home" data-gl={gl ? '3d' : 'still'}>
      {StageView && <StageView sounds={sounds} reducedMotion={reducedMotion} shot={shot} debug={debug} onReady={setScene} onStory={onStory} />}
      <Hero still={!gl} />
      <div className="story-pair story-left">
        {/* Reached when the pair's top meets the nav bar, the moment its slot sticks. */}
        <span className="pair-marker" data-anchor="tty" aria-hidden="true" />
        <div className="slot-col">
          <Slot name="tty" still={gl ? null : 'cups'} markers={['tty', 'phone', 'cups']} />
        </div>
        <div className="story-text">
          <WhatIsATty scene={scene} mux={mux} flowRef={flowRef} />
          <WhyItMatters />
        </div>
      </div>
      <div className="story-pair story-right">
        <span className="pair-marker" data-anchor="project" aria-hidden="true" />
        <div className="story-text">
          <WhatThisIs />
        </div>
        <div className="slot-col">
          <Slot name="project" still={gl ? null : 'project'} markers={['project']} />
        </div>
      </div>
      <TryIt scene={scene} sounds={sounds} gl={gl} mux={mux} />
    </div>
  );
}
