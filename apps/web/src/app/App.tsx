import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, usePath } from './router.tsx';
import { SettingsControls, SettingsProvider } from './settings.tsx';
import { HomePage } from '../home/HomePage.tsx';
import { SoundToggle } from '../home/sound.tsx';
import { DecodePage } from '../decode/DecodePage.tsx';

const LivePage = lazy(() => import('../live/LivePage.tsx'));
const TtyPage = lazy(() => import('../tty/TtyPage.tsx'));
const MediumPage = lazy(() => import('../medium/MediumPage.tsx'));
const LabPage = lazy(() => import('../lab/LabPage.tsx'));
const DevicePage = lazy(() => import('../device/DevicePage.tsx'));

interface Route {
  path: string;
  label: string;
  title: string;
  Page: ComponentType;
}

/** In the order of the home page's story (site-flow SF-7). */
export const ROUTES: Route[] = [
  { path: '/live', label: 'Live', title: 'Answer a TTY call', Page: LivePage },
  { path: '/medium', label: 'Medium (AI)', title: 'Medium: AI on the line', Page: MediumPage },
  { path: '/tty', label: 'TTY', title: 'Virtual TTY', Page: TtyPage },
  { path: '/device', label: 'TTY in 3D', title: 'What a TTY looks like', Page: DevicePage },
  { path: '/decode', label: 'Decode', title: 'Decode a recording', Page: DecodePage },
  { path: '/lab', label: 'Lab', title: 'Lab: measured robustness', Page: LabPage },
];

export const REPO_URL = 'https://github.com/CatBot-3/Kiroween-26';

function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p>
        There is no page at this address. Go to the <Link href="/">home page</Link> or pick a page from the menu.
      </p>
    </>
  );
}

export function App() {
  const path = usePath();
  const route = ROUTES.find((r) => r.path === path);
  const home = path === '/';
  const Page = home ? HomePage : route?.Page ?? NotFound;
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.title = route ? `${route.title} - GhostLine` : 'GhostLine';
    setMenuOpen(false);
    // Move focus to the page on client-side navigation so screen readers announce it.
    if (first.current) first.current = false;
    else mainRef.current?.focus();
  }, [path, route]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <SettingsProvider>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <Link className="brand" href="/">
          GhostLine
        </Link>
        {home && <SoundToggle className="nav-sound" />}
        <button
          type="button"
          className="menu-button"
          aria-expanded={menuOpen}
          aria-controls="site-menu"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
            <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          Menu
        </button>
        <div id="site-menu" className="site-menu" data-open={menuOpen}>
          <nav className="nav" aria-label="Main">
            <ul>
              {ROUTES.map((r) => (
                <li key={r.path}>
                  <Link href={r.path} aria-current={r.path === path ? 'page' : undefined}>
                    {r.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <SettingsControls />
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className={home ? 'home-main' : undefined}>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <Page />
        </Suspense>
      </main>
      <footer className="site-footer">
        <p>
          GhostLine is a prototype. It is <strong>not a relay service</strong> and <strong>not for emergencies</strong>.
          TTY users can call 911 directly. It has not yet been tested with TTY users.
        </p>
        <nav aria-label="All tools" className="footer-nav">
          <ul>
            {ROUTES.map((r) => (
              <li key={r.path}>
                <Link href={r.path}>{r.title}</Link>
              </li>
            ))}
            <li>
              <a href={REPO_URL}>Source code on GitHub</a>
            </li>
          </ul>
        </nav>
      </footer>
    </SettingsProvider>
  );
}
