import { lazy, Suspense, useEffect, useRef, type ComponentType } from 'react';
import { Link, usePath } from './router.tsx';
import { SettingsControls, SettingsProvider } from './settings.tsx';
import { HomePage } from './HomePage.tsx';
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

export const ROUTES: Route[] = [
  { path: '/decode', label: 'Decode', title: 'Decode a recording', Page: DecodePage },
  { path: '/live', label: 'Live', title: 'Answer a TTY call', Page: LivePage },
  { path: '/tty', label: 'TTY', title: 'Virtual TTY', Page: TtyPage },
  { path: '/device', label: 'TTY in 3D', title: 'What a TTY looks like', Page: DevicePage },
  { path: '/medium', label: 'Medium (AI)', title: 'Medium: AI on the line', Page: MediumPage },
  { path: '/lab', label: 'Lab', title: 'Lab: measured robustness', Page: LabPage },
];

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
  const Page = path === '/' ? HomePage : route?.Page ?? NotFound;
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
      <header className="site-header">
        <Link className="brand" href="/">
          GhostLine
        </Link>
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
      </header>
      <main id="main" ref={mainRef} tabIndex={-1}>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <Page />
        </Suspense>
      </main>
      <footer className="site-footer">
        <p>
          GhostLine is a prototype. It is <strong>not a relay service</strong> and <strong>not for emergencies</strong>.
          TTY users can call 911 directly. Audio is processed on this device and never uploaded.
        </p>
      </footer>
    </SettingsProvider>
  );
}
