import { describe, expect, it, vi } from 'vitest';
import { SCRIPT, SimAborted, runSimulatedCall, type SimDeps } from './simulatedCall.ts';

const deps = (over: Partial<SimDeps> = {}): SimDeps & { log: string[] } => {
  const log: string[] = [];
  return {
    log,
    playCaller: async (i) => (log.push(`caller${i}`), 1),
    sendReply: async (t) => (log.push(`reply:${t}`), 1),
    waitForUserTurn: async () => void log.push('user'),
    sleep: async () => {},
    ...over,
  };
};

describe('runSimulatedCall (VT-2)', () => {
  it('plays the three caller turns and sends the scripted replies in order', async () => {
    const d = deps();
    await runSimulatedCall(d, { signal: new AbortController().signal });
    expect(d.log).toEqual(SCRIPT.map((s) => (s.side === 'caller' ? `caller${s.fixture}` : `reply:${s.text}`)));
    expect(d.log.filter((x) => x.startsWith('caller'))).toHaveLength(3);
  });

  it('every scripted reply ends with GA or SK', () => {
    for (const s of SCRIPT) if (s.side === 'reply') expect(s.text).toMatch(/ (GA|SK)$|^BYE SK$/);
  });

  it('manual mode waits for the user instead of sending replies', async () => {
    const d = deps();
    await runSimulatedCall(d, { signal: new AbortController().signal, manual: true });
    expect(d.log.filter((x) => x === 'user')).toHaveLength(3);
    expect(d.log.some((x) => x.startsWith('reply'))).toBe(false);
  });

  it('stops when aborted', async () => {
    const ac = new AbortController();
    const play = vi.fn(async () => {
      ac.abort();
      return 1;
    });
    const d = deps({
      playCaller: play,
      sleep: (_ms, signal) => (signal.aborted ? Promise.reject(new SimAborted()) : Promise.resolve()),
    });
    await expect(runSimulatedCall(d, { signal: ac.signal })).rejects.toBeInstanceOf(SimAborted);
    expect(play).toHaveBeenCalledTimes(1);
  });
});
