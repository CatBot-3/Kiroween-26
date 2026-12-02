import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Theme = 'phosphor' | 'contrast';
export type TextSize = 's' | 'm' | 'l';

export interface Settings {
  theme: Theme;
  size: TextSize;
}

const KEY = 'ghostline.settings';
const DEFAULTS: Settings = { theme: 'phosphor', size: 's' };

function load(): Settings {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<Settings>;
    return {
      theme: v.theme === 'contrast' ? 'contrast' : 'phosphor',
      size: v.size === 'm' || v.size === 'l' ? v.size : 's',
    };
  } catch {
    return DEFAULTS;
  }
}

const Ctx = createContext<{ settings: Settings; update: (s: Partial<Settings>) => void }>({
  settings: DEFAULTS,
  update: () => {},
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load);
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.theme = settings.theme;
    html.dataset.size = settings.size;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* storage disabled: settings last for this visit only */
    }
  }, [settings]);
  return (
    <Ctx.Provider value={{ settings, update: (s) => setSettings((old) => ({ ...old, ...s })) }}>{children}</Ctx.Provider>
  );
}

export const useSettings = () => useContext(Ctx);

export function SettingsControls() {
  const { settings, update } = useSettings();
  return (
    <div className="settings">
      <button
        type="button"
        aria-pressed={settings.theme === 'contrast'}
        onClick={() => update({ theme: settings.theme === 'contrast' ? 'phosphor' : 'contrast' })}
      >
        High contrast
      </button>
      <fieldset className="size-picker">
        <legend>Text size</legend>
        {(['s', 'm', 'l'] as const).map((s) => (
          <label key={s}>
            <input type="radio" name="text-size" checked={settings.size === s} onChange={() => update({ size: s })} />
            <span aria-hidden="true" className={`size-sample size-${s}`}>A</span>
            <span className="sr-only">{s === 's' ? 'Normal' : s === 'm' ? 'Large' : 'Largest'}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
