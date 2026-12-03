import { describe, expect, it, vi } from 'vitest';
import { CRISIS_MESSAGE, EMERGENCY_MESSAGE, formatSse, SseParser, type MediumEvent, type RxChar } from '@ghostline/medium';
import { decodeSamples, TTY_CHARSET, type CharEvent } from '@ghostline/modem';
import type { MediumClient } from './client.ts';
import { SIM_CALLERS } from './garbled.ts';
import { processTurn, type MediumRow, type TurnDeps, type TurnTimings } from './processTurn.ts';

const chars = (text: string, t = 1): Array<RxChar & { t1: number }> =>
  [...text].map((ch, i) => ({ ch, code: 0, shift: 'LTRS', confidence: 0.9, t1: t + i * 0.165 }));

function deps(over: Partial<TurnDeps> & { events?: MediumEvent[] } = {}) {
  const sent: string[] = [];
  const row: Partial<MediumRow> = {};
  const stream = vi.fn(async (_req, onEvent: (e: MediumEvent) => void) => {
    // Go through the wire format so the client sees what the bridge sends.
    const p = new SseParser();
    for (const e of p.push((over.events ?? []).map(formatSse).join(''))) onEvent(e);
  });
  const client: MediumClient = { health: async () => ({ enabled: true, provider: 'mock' }), stream };
  const d: TurnDeps = {
    mode: 'assistant',
    orgProfile: '',
    answered: true,
    available: true,
    history: [],
    client,
    send: async (t) => (sent.push(t), { start: 11 + sent.length * 0.1 }),
    update: (p) => Object.assign(row, p),
    pushHistory: () => {},
    onEmergencyStop: vi.fn(),
    ...over,
  };
  return { d, sent, row, stream };
}

describe('processTurn (browser Medium pipeline)', () => {
  it('LB-4.3: an emergency turn transmits the 911 message and never reaches the network', async () => {
    const { d, sent, stream, row } = deps();
    await processTurn(chars('MY HUSBAND HAS CHEST PUIN GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([EMERGENCY_MESSAGE]);
    expect(row.status).toBe('emergency');
    expect(d.onEmergencyStop).toHaveBeenCalled();
  });

  it('LB-9: self-harm turn sends crisis resources locally', async () => {
    const { d, sent, stream } = deps();
    await processTurn(chars('I WANT TO KILL MYSELF GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([CRISIS_MESSAGE]);
  });

  it('LB-5: when unavailable, nothing is sent anywhere', async () => {
    const { d, sent, stream, row } = deps({ available: false });
    await processTurn(chars('HELLO GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(row.status).toBe('error');
  });

  it('LB-2.2 / LB-1.2: tokens are transmitted as words complete, and the turn is valid TTY text', async () => {
    const events: MediumEvent[] = [
      { event: 'repaired', data: { text: 'HELLO' } },
      { event: 'token', data: { text: 'Sure, the' } },
      { event: 'token', data: { text: ' clinic 😀 opens at 9' } },
      { event: 'token', data: { text: ' AM' } },
      { event: 'done', data: { reply: 'SURE, THE CLINIC OPENS AT 9 AM GA', stop: false } },
    ];
    const { d, sent, row } = deps({ events });
    await processTurn(chars('WHEN DO YOU OPEN GA'), d);
    expect(sent.length).toBeGreaterThan(2);
    expect(sent[0]).toBe('SURE,');
    const all = sent.join('');
    expect(all).toBe('SURE, THE CLINIC OPENS AT 9 AM GA');
    for (const c of all) expect(TTY_CHARSET.has(c)).toBe(true);
    expect(row.repaired).toBe('HELLO');
    expect(row.firstToneSeconds).toBeGreaterThan(0);
    expect(row.status).toBe('done');
  });

  it('assistant mode before "Answer as AI": repairs locally, sends nothing', async () => {
    const { d, sent, stream, row } = deps({ answered: false });
    await processTurn(chars('HELLO GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(row.status).toBe('repaired');
  });

  it('helper mode: emergency is shown to the person, never transmitted', async () => {
    const { d, sent } = deps({ mode: 'helper' });
    await processTurn(chars('PLEASE CALL 911 GA'), d);
    expect(sent).toEqual([]);
  });

  it('the simulated emergency caller really decodes to text the guardrail catches', () => {
    const c = SIM_CALLERS.find((x) => x.id === 'emergency')!;
    const { samples, sampleRate } = c.render();
    const ev = decodeSamples(samples, { sampleRate }).filter((e): e is CharEvent => e.kind === 'char');
    const text = ev.map((e) => e.char).join('');
    expect(text).toContain('CHEST PUIN');
  });
});

describe('processTurn timing split (LB-2 diagnostic, deterministic clock)', () => {
  /** Every char ends at t1 = 10 s. The clock only moves when a step says so. */
  const turn = (text: string) => chars(text).map((c) => ({ ...c, t1: 10 }));

  function run(opts: {
    steps: Array<number | MediumEvent>; // number = advance the clock, event = deliver it
    over?: Partial<TurnDeps>;
    startAt?: number;
    soundDelay?: number;
    soundNull?: boolean;
    text?: string;
    fail?: Error;
  }) {
    let t = opts.startAt ?? 10;
    const out: TurnTimings[] = [];
    const client: MediumClient = {
      health: async () => ({ enabled: true, provider: 'mock' }),
      stream: async (_r, onEvent) => {
        for (const s of opts.steps) {
          if (typeof s === 'number') t += s;
          else onEvent(s);
        }
        if (opts.fail) throw opts.fail;
      },
    };
    const row: Partial<MediumRow> = {};
    const d: TurnDeps = {
      mode: 'assistant',
      orgProfile: '',
      answered: true,
      available: true,
      history: [],
      client,
      send: async () => (opts.soundNull ? null : { start: t + (opts.soundDelay ?? 0) }),
      update: (p) => Object.assign(row, p),
      pushHistory: () => {},
      onEmergencyStop: () => {},
      now: () => t,
      onTiming: (x) => out.push(x),
      ...opts.over,
    };
    return { go: () => processTurn(turn(opts.text ?? 'HELLO GA'), d), out, row };
  }
  const tok = (text: string): MediumEvent => ({ event: 'token', data: { text } });
  const done = (reply: string): MediumEvent => ({ event: 'done', data: { reply, stop: false } });

  it('splits turn end -> request -> first text -> first sound, and matches firstToneSeconds', async () => {
    const r = run({ startAt: 10.5, steps: [0.25, tok('Sure, the '), 0.5, tok('clinic opens'), done('SURE, THE CLINIC OPENS GA')], soundDelay: 0.125 });
    await r.go();
    expect(r.out).toEqual([
      { path: 'streamed', textSource: 'token', turnEndToRequest: 0.5, requestToText: 0.25, textToSound: 0.125, turnEndToSound: 0.875 },
    ]);
    expect(r.row.firstToneSeconds).toBeCloseTo(0.875, 9);
    expect(r.row.timings).toEqual(r.out[0]);
  });

  it('buffered or same-tick events give zero-length spans, not missing ones', async () => {
    const r = run({ steps: [tok('Hello there '), tok('friend '), done('HELLO THERE FRIEND GA')] });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'streamed', turnEndToRequest: 0, requestToText: 0, textToSound: 0, turnEndToSound: 0 });
  });

  it('absent tokens: the final reply of `done` is the text source (fallback)', async () => {
    const r = run({ steps: [0.5, done('I CANNOT HELP GA')], soundDelay: 0.25 });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'fallback-final', textSource: 'final', requestToText: 0.5, textToSound: 0.25, turnEndToSound: 0.75 });
  });

  it('a first token that is not yet a whole word does not count as text', async () => {
    const r = run({ steps: [tok('Hel'), 0.5, tok('lo there '), done('HELLO THERE GA')] });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'streamed', requestToText: 0.5 });
  });

  it('bridge guardrail replaces the reply and is labelled', async () => {
    const r = run({ steps: [0.25, { event: 'guardrail', data: { kind: 'emergency', text: EMERGENCY_MESSAGE } }, done('')] });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'bridge-guardrail', textSource: 'guardrail', requestToText: 0.25 });
  });

  it('local guardrail: no request, text ready at the decision', async () => {
    const r = run({ steps: [], text: 'PLEASE CALL 911 GA', soundDelay: 0.5 });
    await r.go();
    expect(r.out[0]).toEqual({ path: 'local-guardrail', textSource: 'local', turnEndToRequest: null, requestToText: null, textToSound: 0.5, turnEndToSound: 0.5 });
  });

  it('an empty final reply still transmits a bare GA, labelled as the fallback', async () => {
    const r = run({ steps: [0.5, done('')] });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'fallback-final', textSource: 'final', requestToText: 0.5 });
  });

  it('no reply text at all (stream ends with no token and no done): spans after the request are null', async () => {
    const r = run({ steps: [0.5] });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'no-reply', textSource: null, requestToText: null, textToSound: null, turnEndToSound: null });
    expect(r.out[0]!.turnEndToRequest).toBe(0);
  });

  it('helper mode sends a request but no sound', async () => {
    const r = run({ over: { mode: 'helper' }, steps: [0.5, { event: 'repaired', data: { text: 'HELLO' } }, done('')] });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'no-reply', turnEndToSound: null });
  });

  it('text ready but the line scheduled no sound: sound spans stay null', async () => {
    const r = run({ steps: [tok('Hello there '), done('HELLO THERE GA')], soundNull: true });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'streamed', requestToText: 0, textToSound: null, turnEndToSound: null });
    expect(r.row.firstToneSeconds).toBeUndefined();
  });

  it('not sent (unavailable, or before "Answer as AI"): no request time', async () => {
    for (const over of [{ available: false }, { answered: false }]) {
      const r = run({ over, steps: [] });
      await r.go();
      expect(r.out[0]).toEqual({ path: 'not-sent', textSource: null, turnEndToRequest: null, requestToText: null, textToSound: null, turnEndToSound: null });
    }
  });

  it('a stream failure after some text keeps the partial timings, path error', async () => {
    const r = run({ steps: [tok('Hello there '), 0.5], fail: new Error('boom'), soundDelay: 0.25 });
    await r.go();
    expect(r.out[0]).toMatchObject({ path: 'error', requestToText: 0, textToSound: 0.25 });
  });

  it('timings hold numbers and labels only, never text', async () => {
    const r = run({ steps: [tok('SECRET words '), done('SECRET words GA')] });
    await r.go();
    expect(JSON.stringify(r.out[0])).not.toMatch(/SECRET|HELLO|http|key/i);
  });

  it('without a clock, nothing is reported and behaviour is unchanged', async () => {
    const { d, row } = deps({ events: [{ event: 'token', data: { text: 'Hi there ' } }, { event: 'done', data: { reply: 'HI THERE GA', stop: false } }] });
    await processTurn(chars('HELLO GA'), d);
    expect(row.timings).toBeUndefined();
    expect(row.firstToneSeconds).toBeGreaterThan(0);
  });
});
