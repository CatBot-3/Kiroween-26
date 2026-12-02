import { describe, expect, it } from 'vitest';
import { captureErrorMessage, checkSettings } from './capture.ts';
import { supportProblems } from './support.ts';
import { nextStart } from './txQueue.ts';

describe('LA-2 settings check', () => {
  it('no warnings when all processing is off', () => {
    expect(checkSettings({ echoCancellation: false, noiseSuppression: false, autoGainControl: false })).toEqual([]);
  });
  it('warns when the browser turned processing on or did not report it', () => {
    const w = checkSettings({ echoCancellation: true, noiseSuppression: false });
    expect(w).toHaveLength(2);
    expect(w[0]).toMatch(/turned on echo cancellation/);
    expect(w[1]).toMatch(/did not report whether automatic gain control/);
  });
});

describe('LA-6.2 error messages', () => {
  it('says what happened and what to do', () => {
    expect(captureErrorMessage({ name: 'NotAllowedError' })).toMatch(/denied.*Allow microphone access/);
    expect(captureErrorMessage({ name: 'NotFoundError' })).toMatch(/No microphone was found/);
    expect(captureErrorMessage({ name: 'NotReadableError' })).toMatch(/in use by another app/);
  });
});

describe('LA-4.3 support problems', () => {
  it('names what is missing', () => {
    expect(supportProblems({ secure: false, getUserMedia: true, audioWorklet: true, safari: false })[0]).toMatch(/https/);
    expect(supportProblems({ secure: true, getUserMedia: true, audioWorklet: false, safari: false })[0]).toMatch(/AudioWorklet/);
    expect(supportProblems({ secure: true, getUserMedia: true, audioWorklet: true, safari: true })).toEqual([]);
  });
});

describe('LA-7.4 transmit scheduling', () => {
  it('never overlaps the queue and keeps a small lead', () => {
    expect(nextStart(10, 0)).toBeCloseTo(10.05);
    expect(nextStart(10, 12)).toBe(12);
  });
});
