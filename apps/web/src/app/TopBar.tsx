// The site's top bar (site-polish SP-1): the wordmark, three task links, a More menu, and on the
// right the sound button (home page) and the Aa popover with High contrast and Text size. Below
// the fold-out width every link sits in one Menu panel. The bar's height is written to --bar-h,
// which the page uses for scroll-padding-top and every sticky offset, so nothing sits under it.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { Link } from './router.tsx';
import { SettingsControls, useSettings, type TextSize } from './settings.tsx';
import { SoundToggle } from '../home/sound.tsx';

/** Below these widths the links fold into the Menu panel; larger text needs more room. */
const FOLD_BELOW: Record<TextSize, number> = { s: 900, m: 1100, l: 1440 };

function useFold(): boolean {
  const { settings } = useSettings();
  const query = `(max-width: ${FOLD_BELOW[settings.size] - 1}px)`;
  const [fold, setFold] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    setFold(mq.matches);
    const f = () => setFold(mq.matches);
    mq.addEventListener?.('change', f);
    return () => mq.removeEventListener?.('change', f);
  }, [query]);
  return fold;
}

export interface BarLink {
  path: string;
  label: string;
  group: 'task' | 'more';
}

interface Popover {
  open: boolean;
  toggle(): void;
  close(): void;
  button: RefObject<HTMLButtonElement | null>;
  box: RefObject<HTMLDivElement | HTMLLIElement | null>;
  /** Focus moving to a control outside the popover closes it. */
  onBlur(e: FocusEvent): void;
}

/**
 * A disclosure popover: Escape closes it and returns focus to its button; a pointer down outside
 * it, focus moving to another control or a route change closes it.
 */
function usePopover(path: string): Popover {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement | HTMLLIElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return {
    open,
    toggle: () => setOpen((o) => !o),
    close: () => setOpen(false),
    button,
    box,
    onBlur: (e) => {
      // A click on plain text inside the popover moves focus nowhere (relatedTarget null): keep it open.
      const next = e.relatedTarget as Node | null;
      if (open && next && !box.current?.contains(next)) setOpen(false);
    },
  };
}

function Chevron() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" className="chevron">
      <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NavLink({ to, path, onNavigate, children }: { to: string; path: string; onNavigate(): void; children: ReactNode }) {
  return (
    <Link href={to} aria-current={to === path ? 'page' : undefined} onClick={onNavigate}>
      {children}
    </Link>
  );
}

/** Writes the bar's height to --bar-h on <html> and returns it (px). */
function useBarHeight(ref: RefObject<HTMLElement | null>): number {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const write = () => {
      const px = Math.round(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--bar-h', `${px}px`);
      setH(px);
    };
    write();
    const ro = new ResizeObserver(write);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return h;
}

/**
 * True while the bar is over the home page's hero with nothing under it: until the top of the
 * hero's content reaches the bar. From then on the bar is solid, so no text slides under it.
 */
function useOverHero(home: boolean, barH: number): boolean {
  const [over, setOver] = useState(home);
  useEffect(() => {
    if (!home) {
      setOver(false);
      return;
    }
    const hero = document.querySelector('.hero-top');
    if (!hero || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setOver(e.isIntersecting), { rootMargin: `-${Math.max(1, barH)}px 0px 0px 0px` });
    io.observe(hero);
    return () => io.disconnect();
  }, [home, barH]);
  return home && over;
}

export function TopBar({ links, path, home }: { links: readonly BarLink[]; path: string; home: boolean }) {
  const header = useRef<HTMLElement>(null);
  const barH = useBarHeight(header);
  const overHero = useOverHero(home, barH);
  const fold = useFold();
  const menu = usePopover(path);
  const more = usePopover(path);
  const aa = usePopover(path);
  const tasks = links.filter((l) => l.group === 'task');
  const extra = links.filter((l) => l.group === 'more');
  const inMore = extra.some((l) => l.path === path);
  // A link to the page already open changes no route, so the menus close on any link click.
  const closeMenus = () => {
    menu.close();
    more.close();
  };

  return (
    <header ref={header} className="site-header" data-over-hero={(overHero && !menu.open) || undefined} data-fold={fold || undefined}>
      <Link className="brand" href="/" aria-current={home ? 'page' : undefined}>
        GhostLine
      </Link>
      <div className="site-menu-wrap" ref={menu.box as RefObject<HTMLDivElement>} onBlur={menu.onBlur}>
        <button
          ref={menu.button}
          type="button"
          className="menu-button"
          aria-expanded={menu.open}
          aria-controls="site-menu"
          onClick={menu.toggle}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
            <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          Menu
        </button>
        <div id="site-menu" className="site-menu" data-open={menu.open}>
          <nav className="nav" aria-label="Main">
            <ul className="nav-list">
              {tasks.map((l) => (
                <li key={l.path}>
                  <NavLink to={l.path} path={path} onNavigate={closeMenus}>
                    {l.label}
                  </NavLink>
                </li>
              ))}
              <li className="nav-more" ref={more.box as RefObject<HTMLLIElement>} onBlur={more.onBlur} data-open={more.open}>
                <button
                  ref={more.button}
                  type="button"
                  className="more-button"
                  aria-expanded={more.open}
                  aria-controls="more-list"
                  data-active={inMore || undefined}
                  onClick={more.toggle}
                >
                  More
                  <Chevron />
                </button>
                <ul id="more-list" className="more-list">
                  {extra.map((l) => (
                    <li key={l.path}>
                      <NavLink to={l.path} path={path} onNavigate={closeMenus}>
                        {l.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            </ul>
          </nav>
        </div>
      </div>
      <div className="bar-tools">
        {home && <SoundToggle className="nav-sound" />}
        <div className="aa" ref={aa.box as RefObject<HTMLDivElement>} onBlur={aa.onBlur} data-open={aa.open}>
          <button
            ref={aa.button}
            type="button"
            className="aa-button"
            aria-expanded={aa.open}
            aria-controls="display-settings"
            aria-label="Text size and contrast"
            title="Text size and contrast"
            onClick={aa.toggle}
          >
            <span aria-hidden="true">Aa</span>
          </button>
          <div id="display-settings" className="popover aa-popover" role="group" aria-label="Text size and contrast">
            <SettingsControls />
          </div>
        </div>
      </div>
    </header>
  );
}
