import { lazy, Suspense, useEffect, useRef, type ComponentType } from 'react';
import { Link, usePath } from './router.tsx';
import { SettingsProvider } from './settings.tsx';
import { TopBar } from './TopBar.tsx';
import { HomePage } from '../home/HomePage.tsx';
import { DecodePage } from '../decode/DecodePage.tsx';

const LivePage = lazy(() => import('../live/LivePage.tsx'));
const TtyPage = lazy(() => import('../tty/TtyPage.tsx'));
const MediumPage = lazy(() => import('../medium/MediumPage.tsx'));
const LabPage = lazy(() => import('../lab/LabPage.tsx'));
const DevicePage = lazy(() => import('../device/DevicePage.tsx'));

interface Route {
  path: string;
  /** Name in the top bar (site-polish SP-1.1). */
  label: string;
  /** Task links sit in the bar; the others in its More menu. */
  group: 'task' | 'more';
  title: string;
  Page: ComponentType;
}

/** In the order of the home page's story (site-flow SF-7); the footer lists them in this order. */
export const ROUTES: Route[] = [
  { path: '/live', label: 'Answer a call', group: 'task', title: 'Answer a TTY call', Page: LivePage },
  { path: '/medium', label: 'AI on the line', group: 'task', title: 'Medium: AI on the line', Page: MediumPage },
  { path: '/tty', label: 'Virtual TTY', group: 'more', title: 'Virtual TTY', Page: TtyPage },
  { path: '/device', label: 'Try a TTY', group: 'task', title: 'What a TTY looks like', Page: DevicePage },
  { path: '/decode', label: 'Decode a recording', group: 'more', title: 'Decode a recording', Page: DecodePage },
  { path: '/lab', label: 'Lab', group: 'more', title: 'Lab: measured robustness', Page: LabPage },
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

  useEffect(() => {
    document.title = route ? `${route.title} - GhostLine` : 'GhostLine';
    // Move focus to the page on client-side navigation so screen readers announce it.
    if (first.current) first.current = false;
    else mainRef.current?.focus();
  }, [path, route]);

  return (
    <SettingsProvider>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <TopBar links={ROUTES} path={path} home={home} />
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
