// Lights that follow the line state (signal, sending, receive muted) can change many times a
// second when tones start and stop. tty-3d T3-2.3: no effect flashes more than 3 times per second.
// A light here stays on for at least MIN_ON_MS and off for at least MIN_OFF_MS, so one on-off
// cycle takes at least 0.5 s: at most 2 flashes a second.
import { useEffect, useRef, useState } from 'react';

export const MIN_ON_MS = 350;
export const MIN_OFF_MS = 150;

/** How long a light that changed at `since` must keep its state before it may change (ms, 0 = now). */
export function holdLeft(lit: boolean, since: number, now: number): number {
  return Math.max(0, since + (lit ? MIN_ON_MS : MIN_OFF_MS) - now);
}

/** `want`, held so it never flashes faster than the limit above. */
export function useSteady(want: boolean): boolean {
  const [lit, setLit] = useState(want);
  const since = useRef(-Infinity);
  useEffect(() => {
    if (want === lit) return;
    const id = setTimeout(() => {
      since.current = Date.now();
      setLit(want);
    }, holdLeft(lit, since.current, Date.now()));
    return () => clearTimeout(id);
  }, [want, lit]);
  return lit;
}
