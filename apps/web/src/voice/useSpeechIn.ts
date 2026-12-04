import { useCallback, useEffect, useRef, useState } from 'react';

/** Minimal Web Speech API types; not every TypeScript DOM lib has them. */
interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [i: number]: RecognitionAlternative;
}
interface RecognitionResultEvent {
  resultIndex: number;
  results: { readonly length: number; [i: number]: RecognitionResult };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
interface RecognitionCtor {
  new (): Recognition;
  available?(o: { langs: string[]; processLocally: boolean }): Promise<Availability>;
  install?(o: { langs: string[]; processLocally: boolean }): Promise<boolean>;
}

export type SpeechEngine = 'checking' | 'local' | 'downloadable' | 'installing' | 'cloud' | 'unsupported';

const LANG = 'en-US';
/** Wait after the last pause reason ends before listening again (VM-3.2). */
export const RESUME_DELAY_MS = 400;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface SpeechInOptions {
  onFinal(text: string): void;
  /** Recognition must not run (VM-3.1). */
  paused: boolean;
}

export interface SpeechIn {
  engine: SpeechEngine;
  /** The user agreed to the browser's speech service for this visit (VM-4.2). */
  consented: boolean;
  /** Talk is switched on by the user. */
  on: boolean;
  /** The recogniser is running right now. */
  active: boolean;
  interim: string;
  error: string;
  setOn(on: boolean): void;
  allowCloud(): void;
  install(): Promise<void>;
  /** Talk can be switched on (engine ready and, for cloud, consent given). */
  ready: boolean;
}

/** Speech-to-text for replies: on-device first, browser service only with consent (VM-2, VM-3, VM-4). */
export function useSpeechIn({ onFinal, paused }: SpeechInOptions): SpeechIn {
  const Ctor = useRef(recognitionCtor()).current;
  const [engine, setEngine] = useState<SpeechEngine>(Ctor ? 'checking' : 'unsupported');
  const [consented, setConsented] = useState(false);
  const [on, setOnState] = useState(false);
  const [active, setActive] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<Recognition | null>(null);
  const running = useRef(false);
  const wanted = useRef(false);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  useEffect(() => {
    if (!Ctor) return;
    let cancelled = false;
    void (async () => {
      let next: SpeechEngine = 'cloud';
      try {
        if (Ctor.available) {
          const a = await Ctor.available({ langs: [LANG], processLocally: true });
          next = a === 'available' ? 'local' : a === 'downloadable' || a === 'downloading' ? 'downloadable' : 'cloud';
        }
      } catch {
        next = 'cloud';
      }
      if (!cancelled) setEngine(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [Ctor]);

  const ready = engine === 'local' || (engine === 'cloud' && consented);

  const startNow = useCallback(() => {
    if (!Ctor || running.current || !wanted.current) return;
    if (!rec.current) {
      const r = new Ctor();
      r.lang = LANG;
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (e) => {
        let live = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) {
            if (text.trim()) onFinalRef.current(text.trim());
          } else live += text;
        }
        setInterim(live.trim());
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          wanted.current = false;
          setOnState(false);
          setError('The browser blocked the microphone for speech. Allow it in the address bar, or type your reply.');
        } else if (e.error === 'network') {
          setError('The speech service could not be reached. Type your reply instead.');
        } else {
          setError(`Speech recognition stopped (${e.error}).`);
        }
      };
      r.onend = () => {
        running.current = false;
        setActive(false);
        setInterim('');
        // Chrome ends a session after a stretch of silence; keep listening while Talk is on.
        if (wanted.current) setTimeout(() => startRef.current(), 250);
      };
      rec.current = r;
    }
    rec.current.processLocally = engine === 'local';
    try {
      rec.current.start();
      running.current = true;
      setActive(true);
      setError('');
    } catch {
      /* already started */
    }
  }, [Ctor, engine]);
  const startRef = useRef(startNow);
  startRef.current = startNow;

  // Run only while Talk is on, the engine is ready and nothing asks for a pause.
  useEffect(() => {
    const want = on && ready && !paused;
    wanted.current = want;
    if (!want) {
      if (running.current) rec.current?.abort();
      setInterim('');
      return;
    }
    const id = setTimeout(startNow, RESUME_DELAY_MS);
    return () => clearTimeout(id);
  }, [on, ready, paused, startNow]);

  useEffect(
    () => () => {
      wanted.current = false;
      rec.current?.abort();
    },
    [],
  );

  const install = useCallback(async () => {
    if (!Ctor?.install) return;
    setEngine('installing');
    try {
      const ok = await Ctor.install({ langs: [LANG], processLocally: true });
      setEngine(ok ? 'local' : 'cloud');
      if (!ok) setError('The on-device speech model could not be installed.');
    } catch {
      setEngine('cloud');
      setError('The on-device speech model could not be installed.');
    }
  }, [Ctor]);

  return {
    engine,
    consented,
    on,
    active,
    interim,
    error,
    setOn: setOnState,
    allowCloud: () => setConsented(true),
    install,
    ready,
  };
}
