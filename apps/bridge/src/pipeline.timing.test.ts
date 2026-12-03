import { describe, expect, it } from 'vitest';
import { EMERGENCY_MESSAGE, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { runMediumTurn, type TurnTimings } from './pipeline.ts';
import type { Provider } from './providers/types.ts';

const req = (raw: string, task: MediumRequest['task'] = 'reply'): MediumRequest => ({
  mode: 'assistant',
  task,
  history: [],
  turn: { raw, confidence: [...raw].map(() => 0.9), candidates: [] },
});

/** Provider whose chunks arrive after scripted delays on a fake clock. */
function scripted(clock: { t: number }, steps: Array<[number, string]>): Provider {
  return {
    name: 'scripted',
    async *stream() {
      for (const [wait, text] of steps) {
        clock.t += wait;
        yield text;
      }
    },
  };
}

async function run(r: MediumRequest, provider: Provider, clock = { t: 0 }, outer?: AbortSignal) {
  const events: MediumEvent[] = [];
  const timings: TurnTimings[] = [];
  await runMediumTurn(r, { provider, maxTokens: 100, timeoutMs: 5000, now: () => clock.t, onTiming: (t) => timings.push(t) }, (e) => events.push(e), outer);
  return { events, timings };
}

describe('turn timings', () => {
  it('splits first delta, REPAIRED receipt and first reply word', async () => {
    const clock = { t: 0 };
    const p = scripted(clock, [
      [3000, 'REPAIRED: HELLO'], // first delta after 3000 ms
      [200, ' THERE\n'], // REPAIRED line completes 200 ms later
      [500, 'HI '], // first reply word 500 ms after that
      [100, 'THERE GA'],
    ]);
    const { events, timings } = await run(req('HELLO GA'), p, clock);
    expect(events.map((e) => e.event)).toContain('token');
    expect(timings).toHaveLength(1);
    expect(timings[0]).toMatchObject({ path: 'reply', prepare: 0, firstDelta: 3000, repaired: 200, firstToken: 500, startToFirstToken: 3700, total: 3800, deltas: 4 });
  });

  it('reports a repair-only turn without a first token', async () => {
    const clock = { t: 0 };
    const { timings } = await run(req('HELLO GA', 'repair'), scripted(clock, [[100, 'REPAIRED: HELLO GA\n']]), clock);
    expect(timings[0]).toMatchObject({ path: 'repair', firstDelta: 100, repaired: 0, firstToken: null, startToFirstToken: null });
  });

  it('labels a synthetic GA when the model gives only the REPAIRED line', async () => {
    const clock = { t: 0 };
    const { events, timings } = await run(req('HELLO GA'), scripted(clock, [[50, 'REPAIRED: HELLO GA\n']]), clock);
    // Wire behavior is unchanged: the shaper still sends a bare GA so the caller is not left in silence.
    const tokens = events.filter((e) => e.event === 'token').map((e) => (e.data as { text: string }).text);
    expect(tokens.join('')).toBe('GA');
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { reply: 'GA', stop: false } });
    // The diagnostic says no provider reply content existed; the token time is that synthetic GA.
    expect(timings[0]).toMatchObject({ path: 'no-reply' });
    expect(timings[0].firstToken).not.toBeNull();
  });

  it('labels a real reply as reply, not no-reply', async () => {
    const clock = { t: 0 };
    const { events, timings } = await run(req('HELLO GA'), scripted(clock, [[50, 'REPAIRED: HELLO GA\nHI GA']]), clock);
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { reply: 'HI GA' } });
    expect(timings[0].path).toBe('reply');
  });

  it('labels a raw-text guardrail and never calls the provider', async () => {
    const clock = { t: 0 };
    const p: Provider = { name: 'spy', stream: () => { throw new Error('called'); } };
    const { timings } = await run(req('PLEASE SEND AN AMBULENCE GA'), p, clock);
    expect(timings[0]).toMatchObject({ path: 'guardrail', firstDelta: null, repaired: null, firstToken: null, deltas: 0 });
  });

  it('labels a guardrail found in the repaired text', async () => {
    const clock = { t: 0 };
    // Benign raw text passes the raw guardrail; only the provider's repaired line is an emergency.
    const { events, timings } = await run(req('HELLO GA'), scripted(clock, [[400, 'REPAIRED: THERE IS AN EMERGENCY GA\n'], [10, 'NEVER SENT']]), clock);
    expect(events.map((e) => e.event)).toEqual(['repaired', 'guardrail', 'done']);
    expect(events.at(-1)).toMatchObject({ data: { reply: EMERGENCY_MESSAGE, stop: true } });
    expect(timings[0]).toMatchObject({ path: 'repaired-guardrail', firstDelta: 400, firstToken: null });
  });

  it('reports a provider error with the time spent before it', async () => {
    const clock = { t: 0 };
    const p: Provider = {
      name: 'broken',
      async *stream() {
        clock.t += 700;
        throw new Error('secret-key-sk-123 failed');
        yield '';
      },
    };
    const { events, timings } = await run(req('HELLO GA'), p, clock);
    expect(events.at(-2)).toMatchObject({ event: 'error' });
    expect(timings[0]).toMatchObject({ path: 'error', firstDelta: null, total: 700 });
    expect(JSON.stringify(timings)).not.toContain('secret');
  });

  it('reports an aborted turn', async () => {
    const ac = new AbortController();
    const clock = { t: 0 };
    const p: Provider = {
      name: 'aborts',
      async *stream() {
        ac.abort();
        throw new Error('aborted');
        yield '';
      },
    };
    const { timings } = await run(req('HELLO GA'), p, clock, ac.signal);
    expect(timings[0].path).toBe('aborted');
  });

  it('carries only numbers and labels, and a throwing sink does not break the turn', async () => {
    const clock = { t: 0 };
    const { timings } = await run(req('MY SECRET GA'), scripted(clock, [[1, 'REPAIRED: MY SECRET GA\nOK GA']]), clock);
    expect(JSON.stringify(timings)).not.toContain('SECRET');
    const events: MediumEvent[] = [];
    await runMediumTurn(req('HI GA'), { provider: scripted(clock, [[1, 'REPAIRED: HI GA\nOK GA']]), maxTokens: 10, timeoutMs: 1000, onTiming: () => { throw new Error('sink'); } }, (e) => events.push(e));
    expect(events.at(-1)?.event).toBe('done');
  });

  it('works without a sink or a clock', async () => {
    const events: MediumEvent[] = [];
    await runMediumTurn(req('HI GA'), { provider: scripted({ t: 0 }, [[0, 'REPAIRED: HI GA\nOK GA']]), maxTokens: 10, timeoutMs: 1000 }, (e) => events.push(e));
    expect(events.at(-1)?.event).toBe('done');
  });
});
