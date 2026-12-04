import { useCallback, useEffect, useRef, useState } from 'react';

/** Text-to-speech with an on-device voice only (VM-1.3, VM-1.5). */
export interface SpeechOut {
  /** A local English voice exists. */
  available: boolean;
  /** Why read-aloud is unavailable, if it is. */
  problem: string;
  voiceName: string;
  speaking: boolean;
  /** The phrase being read now. */
  phrase: string;
  speak(text: string): void;
  cancel(): void;
}

function pickVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const local = voices.filter((v) => v.localService && v.lang.toLowerCase().startsWith('en'));
  return local.find((v) => v.lang.toLowerCase().replace('_', '-') === 'en-us' && v.default) ??
    local.find((v) => v.lang.toLowerCase().replace('_', '-') === 'en-us') ??
    local[0] ??
    null;
}

export function useSpeechOut(): SpeechOut {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [checked, setChecked] = useState(false);
  const [queue, setQueue] = useState<string[]>([]);
  /** Bumped on cancel so end events from cancelled utterances are ignored. */
  const gen = useRef(0);

  useEffect(() => {
    if (!synth) return;
    const update = () => {
      const voices = synth.getVoices();
      setVoice(pickVoice(voices));
      if (voices.length) setChecked(true);
    };
    update();
    synth.addEventListener?.('voiceschanged', update);
    // Some browsers never fire voiceschanged when the list is empty.
    const id = setTimeout(() => setChecked(true), 1500);
    return () => {
      synth.removeEventListener?.('voiceschanged', update);
      clearTimeout(id);
    };
  }, [synth]);

  useEffect(() => () => synth?.cancel(), [synth]);

  const speak = useCallback(
    (text: string) => {
      if (!synth || !voice || !text.trim()) return;
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      const g = gen.current;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(watchdog);
        if (g === gen.current) setQueue((q) => q.slice(1));
      };
      // Some engines never fire end for long utterances; do not leave Talk paused forever (VM-3.1).
      const budget = 3000 + text.length * 150;
      let watchdog = setTimeout(done, 30_000 + budget); // queued behind other phrases
      u.onstart = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(done, budget);
      };
      u.onend = done;
      u.onerror = done;
      setQueue((q) => [...q, text]);
      synth.speak(u);
    },
    [synth, voice],
  );

  const cancel = useCallback(() => {
    if (!synth) return;
    gen.current += 1;
    setQueue([]);
    synth.cancel();
  }, [synth]);

  const problem = !synth
    ? 'This browser cannot read text aloud.'
    : !voice && checked
      ? 'No on-device English voice is installed, so read-aloud is off. (Network voices would send the caller\'s words to another company.)'
      : '';

  return {
    available: Boolean(synth && voice),
    problem,
    voiceName: voice?.name ?? '',
    speaking: queue.length > 0,
    phrase: queue[0] ?? '',
    speak,
    cancel,
  };
}
