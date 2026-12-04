// Sound on the home page (site-flow SF-2). Off when the page opens. 'default' plays like 'off'
// and means the visitor has not used the toggle yet: their first own sound action (the diagram's
// play control, a key or a call in the simulator) turns it on. Once they have used the toggle,
// only the toggle changes it.
import { useSyncExternalStore } from 'react';

export type SoundChoice = 'default' | 'on' | 'off';

let choice: SoundChoice = 'default';
const listeners = new Set<() => void>();
const unlockers = new Set<() => void>();

function set(next: SoundChoice): void {
  if (next === choice) return;
  choice = next;
  // Turning sound on happens inside a click or key press: audio started now is allowed later
  // too, also in Safari, which only starts audio created during a user gesture.
  if (next === 'on') for (const u of unlockers) u();
  for (const l of listeners) l();
}

export const homeSound = {
  get choice(): SoundChoice {
    return choice;
  },
  get on(): boolean {
    return choice === 'on';
  },
  /** The "Sound on" toggle. */
  toggle(): void {
    set(choice === 'on' ? 'off' : 'on');
  },
  /** A visitor action that makes sound: turns sound on unless the visitor turned it off. */
  request(): void {
    if (choice === 'default') set('on');
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Called, inside the visitor's gesture, whenever sound turns on. */
  onUnlock(u: () => void): () => void {
    unlockers.add(u);
    return () => unlockers.delete(u);
  },
  /** Tests only. */
  reset(): void {
    set('default');
  },
};

export function useHomeSound(): boolean {
  return useSyncExternalStore(homeSound.subscribe, () => homeSound.on, () => false);
}

/** The toggle, shown in the hero and in the nav on the home page; both show the same state. */
export function SoundToggle({ className }: { className?: string }) {
  const on = useHomeSound();
  return (
    <button type="button" className={`sound-toggle ${className ?? ''}`} aria-pressed={on} onClick={() => homeSound.toggle()}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" className="sound-icon">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        {on ? (
          <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        )}
      </svg>
      <span className="sound-label">Sound on</span>
    </button>
  );
}
