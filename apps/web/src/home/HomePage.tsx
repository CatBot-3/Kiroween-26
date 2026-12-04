// Route /: the scroll story (site-flow SF-1). Every word is HTML in reading order; the 3D stage
// (loaded later, after the hero has painted) only decorates it and becomes the simulator.
import { Link } from '../app/router.tsx';
import { SoundToggle } from './sound.tsx';
import './home.css';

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

function Hero() {
  return (
    <section className="home-hero" aria-labelledby="home-title">
      <h1 id="home-title" className="hero-title">
        GhostLine
      </h1>
      <p className="hero-lede">
        GhostLine lets you answer a TTY text-telephone call in your web browser: it reads the caller&apos;s typing aloud and
        sends your spoken reply back as TTY tones, with nothing to install.
      </p>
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

function WhatIsATty() {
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
      <ol className="flow-steps" aria-label="From a key press to the phone line">
        <li>You type HELLO GA.</li>
        <li>Each character becomes a 5-bit Baudot code, with a shift code before letters or figures.</li>
        <li>Each code is sent as tones: 1400 Hz for mark, 1800 Hz for space, 45.45 baud, about 6 characters a second.</li>
        <li>The TTY&apos;s speaker plays the tones into the handset sitting in its cups.</li>
        <li>The sound travels down the phone line to the other end.</li>
      </ol>
    </section>
  );
}

function WhyItMatters() {
  return (
    <section className="home-section home-why" aria-labelledby="why-title">
      <div className="home-copy">
        <h2 id="why-title">Why it still matters</h2>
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

function TryIt() {
  return (
    <section id="try" className="home-section home-try" aria-labelledby="try-title">
      <h2 id="try-title" className="try-title">
        Try this project
      </h2>
      <div className="try-paths">
        <div className="try-path try-sim">
          <h3>No TTY? Try the web simulator</h3>
          <p>
            A TTY that works in your browser: press its keys and each letter goes out as real TTY tones, or let a simulated
            call come in. Open the <Link href="/device">3D TTY</Link> or the <Link href="/tty">virtual TTY</Link>.
          </p>
          <div className="row try-buttons">
            <Link className="button primary" href="/live">
              Answer a TTY call by voice
            </Link>
            <Link className="button" href="/medium?mode=attendant">
              Let an AI answer
            </Link>
          </div>
        </div>
        <div className="try-path try-have">
          <h3>Have a TTY?</h3>
          <p>A phone number for TTY users is planned; it is not live yet.</p>
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  return (
    <div className="home">
      <Hero />
      <WhatIsATty />
      <WhyItMatters />
      <WhatThisIs />
      <TryIt />
    </div>
  );
}
