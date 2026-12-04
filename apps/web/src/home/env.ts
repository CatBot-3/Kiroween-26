// Small browser checks for the home page that must not pull three.js into the main chunk.
import { useEffect, useState } from 'react';

/** Same test as tty-3d's webglAvailable(), without importing three.js. */
export function hasWebGL(): boolean {
  if (typeof window === 'undefined' || typeof window.WebGLRenderingContext === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** The element that times a story anchor: on narrow screens a marker inside a slot if there is one. */
export function anchorFor(name: string, narrow: boolean): Element | null {
  return (narrow && document.querySelector(`[data-anchor-narrow="${name}"]`)) || document.querySelector(`[data-anchor="${name}"]`);
}

/** True while a media query matches (false where matchMedia is missing, as in jsdom). */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false));
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    setOn(mq.matches);
    const f = () => setOn(mq.matches);
    mq.addEventListener?.('change', f);
    return () => mq.removeEventListener?.('change', f);
  }, [query]);
  return on;
}

export function usePrefersReducedMotion(): boolean {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [on, setOn] = useState(() => q?.matches ?? false);
  useEffect(() => {
    if (!q) return;
    const f = () => setOn(q.matches);
    q.addEventListener?.('change', f);
    return () => q.removeEventListener?.('change', f);
  }, [q]);
  return on;
}
