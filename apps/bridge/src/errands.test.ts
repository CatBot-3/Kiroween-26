import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { EMERGENCY_MESSAGE, NOT_SET_UP, SseParser, type Contact, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { loadConfig } from './config.ts';
import { runMediumTurn } from './pipeline.ts';
import { MockProvider } from './providers/mock.ts';
import type { Provider, ProviderItem } from './providers/types.ts';
import { createBridge, type LogFn } from './server.ts';

// Errands on the bridge (LB-11.3, LB-11.4, LB-11.6, LB-11.8): the bridge only proposes.

const contacts: Contact[] = [{ name: 'ANNA', label: 'DAUGHTER' }];
const DEMO = 'TELL ANNA I WILL BE LATE FOR DINNER GA';
const READ_BACK = 'MESSAGE TO ANNA: I WILL BE LATE FOR DINNER. TYPE Y TO SEND OR N GA';
const turn = (raw: string) => ({ raw, confidence: [...raw].map(() => 0.9), candidates: [] });
const body = (raw: string, extra: Partial<MediumRequest> = {}): MediumRequest => ({ mode: 'assistant', task: 'reply', history: [], turn: turn(raw), contacts, ...extra });
const kinds = (es: MediumEvent[]) => es.map((e) => e.event);
const tokens = (es: MediumEvent[]) => es.map((e) => (e.event === 'token' ? e.data.text : '')).join('');
const done = (es: MediumEvent[]) => {
  const d = es.at(-1);
  if (d?.event !== 'done') throw new Error('last event is not done');
  return d.data;
};

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});
async function start(log: LogFn = () => {}, env: Record<string, string> = { MEDIUM_ENABLED: 'true' }) {
  server = createBridge({ config: loadConfig(env), provider: new MockProvider({ ttftMs: 0, tokenMs: 0 }), log });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function post(base: string, b: unknown) {
  const res = await fetch(base + '/api/medium', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  if (!res.headers.get('content-type')?.includes('event-stream')) return { status: res.status, events: [] as MediumEvent[], json: (await res.json()) as { error: string } };
  return { status: res.status, events: new SseParser().push(await res.text()), json: null };
}

describe('errands with the mock provider (HTTP)', () => {
  it('health says errands are available', async () => {
    const base = await start();
    expect(await (await fetch(base + '/api/health')).json()).toEqual({ enabled: true, provider: 'mock', errands: true, booking: true });
  });
  it('LB-11.6: the demo request gives repaired, errand and done, and no tokens', async () => {
    const r = await post(await start(), body(DEMO));
    expect(kinds(r.events)).toEqual(['repaired', 'errand', 'done']);
    expect(r.events[1]).toEqual({ event: 'errand', data: { to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' } });
    expect(done(r.events).reply).toBe(READ_BACK);
  });
  it('no errand without contacts, and contacts only in Assistant mode', async () => {
    const base = await start();
    const r = await post(base, body(DEMO, { contacts: undefined }));
    expect(kinds(r.events)).not.toContain('errand');
    expect(tokens(r.events)).toMatch(/^\(DEMO, NO AI MODEL\) I READ: TELL ANNA/);
    const bad = await post(base, body(DEMO, { mode: 'attendant' }));
    expect(bad.status).toBe(400);
    expect(bad.json?.error).toMatch(/contacts/);
    expect((await post(base, body(DEMO, { contacts: [{ name: 'ANNA1' }] }))).json?.error).toMatch(/^contacts: The name/);
  });
  it('LB-11.3: an unknown name gets the saved names and no errand', async () => {
    const r = await post(await start(), body('TELL BOB I AM HOME GA'));
    expect(kinds(r.events)).not.toContain('errand');
    expect(tokens(r.events)).toBe('I CAN ONLY SEND TO SAVED CONTACTS: ANNA GA');
  });
  it('LB-11.4: the guardrail runs first', async () => {
    const r = await post(await start(), body('TELL ANNA I HAVE CHEST PAIN GA'));
    expect(kinds(r.events)).toEqual(['repaired', 'guardrail', 'done']);
    expect(done(r.events)).toMatchObject({ reply: EMERGENCY_MESSAGE, stop: true });
  });
  it('LB-11.8: logs carry no contact or message, and no state is kept between requests', async () => {
    const lines: unknown[] = [];
    const base = await start((e) => lines.push(e));
    const a = await post(base, body(DEMO));
    const b = await post(base, body(DEMO));
    expect(b.events).toEqual(a.events);
    const logged = JSON.stringify(lines);
    for (const secret of ['ANNA', 'DAUGHTER', 'DINNER', 'LATE']) expect(logged).not.toContain(secret);
    expect(lines).toHaveLength(2);
  });
});

/** A provider that yields a fixed script; `finished` turns true when the script has run out. */
function scripted(items: ProviderItem[], kind: Provider['errands'] | 'none' = 'tools') {
  const errands = kind === 'none' ? undefined : kind;
  const state = { finished: false };
  const provider: Provider = {
    name: 'scripted',
    errands,
    async *stream() {
      for (const it of items) yield it;
      state.finished = true;
    },
  };
  return { provider, state };
}
async function run(r: MediumRequest, provider: Provider, onEvent?: (e: MediumEvent) => void) {
  const events: MediumEvent[] = [];
  let path = '';
  await runMediumTurn(r, { provider, maxTokens: 100, timeoutMs: 5000, onTiming: (t) => (path = t.path) }, (e) => (events.push(e), onEvent?.(e)));
  return { events, path };
}

describe('errand actions in the pipeline (any provider)', () => {
  it('drops reply text written before the tool call (hold-back gate)', async () => {
    const { provider } = scripted(['REPAIRED: TELL ANNA HI\n', 'REPLY: OK I WILL ', 'TELL HER GA', { action: { to: 'anna', text: 'hi' } }]);
    const { events, path } = await run(body('TELL ANNA HI GA'), provider);
    expect(kinds(events)).toEqual(['repaired', 'errand', 'done']);
    expect(events[1]).toEqual({ event: 'errand', data: { to: 'ANNA', text: 'HI' } });
    expect(path).toBe('errand');
  });
  it('a turn naming a contact with no action sends its held text after the stream ends', async () => {
    const { provider, state } = scripted(['REPAIRED: HOW IS ANNA\n', 'REPLY: I DO NOT ', 'KNOW HOW ANNA IS GA']);
    const at: boolean[] = [];
    const { events } = await run(body('HOW IS ANNA GA'), provider, (e) => e.event === 'token' && at.push(state.finished));
    expect(tokens(events)).toBe('I DO NOT KNOW HOW ANNA IS GA');
    expect(at.length).toBeGreaterThan(0);
    expect(at.every(Boolean)).toBe(true);
  });
  it('the gate also uses the label and the model reading', async () => {
    const { provider, state } = scripted(['REPAIRED: TELL MY DAUGHTER HI\n', 'REPLY: SURE ', 'THING GA']);
    const at: boolean[] = [];
    await run(body('TELL MY DAUGHTR HI GA'), provider, (e) => e.event === 'token' && at.push(state.finished));
    expect(at.every(Boolean)).toBe(true);
  });
  it('a turn that names no contact streams as before, and a late action is ignored', async () => {
    const { provider, state } = scripted(['REPAIRED: WHAT TIME IS IT\n', 'REPLY: I CANNOT ', 'SEE A CLOCK GA', { action: { to: 'ANNA', text: 'HI' } }]);
    const at: boolean[] = [];
    const { events, path } = await run(body('WHAT TIME IS IT GA'), provider, (e) => e.event === 'token' && at.push(state.finished));
    expect(at.some((f) => !f)).toBe(true);
    expect(kinds(events)).not.toContain('errand');
    expect(done(events).reply).toBe('I CANNOT SEE A CLOCK GA');
    expect(path).toBe('reply');
  });
  it('an action before any text, or before the REPAIRED line ends, still emits repaired first', async () => {
    const a = await run(body('TELL ANNA HI GA'), scripted([{ action: { to: 'ANNA', text: 'HI' } }]).provider);
    expect(kinds(a.events)).toEqual(['repaired', 'errand', 'done']);
    expect(a.events[0]).toMatchObject({ data: { source: 'baseline' } });
    const b = await run(body('TELL ANNA HI GA'), scripted(['REPAIRED: TELL ANNA HI', { action: { to: 'ANNA', text: 'HI' } }]).provider);
    expect(b.events[0]).toEqual({ event: 'repaired', data: { text: 'TELL ANNA HI', source: 'provider' } });
    expect(kinds(b.events)).toEqual(['repaired', 'errand', 'done']);
  });
  it('unparsable arguments and over-long text get fixed replies', async () => {
    const bad = await run(body('TELL ANNA HI GA'), scripted(['REPAIRED: TELL ANNA HI\n', { action: { invalid: true } }]).provider);
    expect(tokens(bad.events)).toBe(NOT_SET_UP);
    const long = await run(body('TELL ANNA HI GA'), scripted([{ action: { to: 'ANNA', text: 'X'.repeat(81) } }]).provider);
    expect(done(long.events).reply).toBe('THAT MESSAGE IS TOO LONG. PLEASE KEEP IT TO 80 CHARACTERS GA');
    expect(kinds(long.events)).not.toContain('errand');
  });
  it('the guardrail on the model reading wins over an action', async () => {
    const { events } = await run(body('TELL ANNA HI GA'), scripted(['REPAIRED: TELL ANNA I HAVE CHEST PAIN\n', { action: { to: 'ANNA', text: 'HI' } }]).provider);
    expect(kinds(events)).toEqual(['repaired', 'guardrail', 'done']);
  });
  it('actions are ignored for providers without errands, outside Assistant mode and without contacts', async () => {
    const items: ProviderItem[] = ['REPAIRED: TELL ANNA HI\n', { action: { to: 'ANNA', text: 'HI' } }, 'REPLY: HELLO GA'];
    for (const [r, p] of [
      [body('TELL ANNA HI GA'), scripted(items, 'none').provider],
      [body('TELL ANNA HI GA', { contacts: undefined }), scripted(items).provider],
      [{ ...body('TELL ANNA HI GA'), mode: 'attendant' as const, contacts: undefined }, scripted(items).provider],
    ] as const) {
      const { events } = await run(r, p);
      expect(kinds(events)).not.toContain('errand');
      expect(done(events).reply).toBe('HELLO GA');
    }
  });
});
