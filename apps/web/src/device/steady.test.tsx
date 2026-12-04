// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_OFF_MS, MIN_ON_MS, holdLeft, useSteady } from './steady.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('steady lights (tty-3d T3-2.3)', () => {
  it('holdLeft keeps a light on for MIN_ON_MS and off for MIN_OFF_MS', () => {
    expect(holdLeft(true, 1000, 1000)).toBe(MIN_ON_MS);
    expect(holdLeft(true, 1000, 1000 + MIN_ON_MS + 1)).toBe(0);
    expect(holdLeft(false, 1000, 1050)).toBe(MIN_OFF_MS - 50);
    expect(holdLeft(false, -Infinity, 0)).toBe(0);
  });

  it('turns on at once and stays on through short gaps', () => {
    const { result, rerender } = renderHook(({ want }) => useSteady(want), { initialProps: { want: false } });
    rerender({ want: true });
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
    rerender({ want: false });
    act(() => vi.advanceTimersByTime(100));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(MIN_ON_MS));
    expect(result.current).toBe(false);
  });

  it('a signal toggling 10 times a second flashes at most 3 times in any second', () => {
    const { result, rerender } = renderHook(({ want }) => useSteady(want), { initialProps: { want: false } });
    const rises: number[] = [];
    let prev = result.current;
    for (let t = 0; t < 4000; t += 10) {
      rerender({ want: Math.floor(t / 50) % 2 === 0 });
      act(() => vi.advanceTimersByTime(10));
      if (result.current && !prev) rises.push(t);
      prev = result.current;
    }
    expect(rises.length).toBeGreaterThan(2);
    for (const r of rises) expect(rises.filter((x) => x >= r && x < r + 1000).length).toBeLessThanOrEqual(3);
  });
});
