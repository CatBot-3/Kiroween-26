import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BOOKING_NOT_SET_UP,
  EMERGENCY_MESSAGE,
  SseParser,
  calendarRequest,
  makeCalendar,
  type MediumEvent,
  type MediumRequest,
} from '@ghostline/medium';
import { loadConfig } from './config.ts';
import { runMediumTurn } from './pipeline.ts';
import { MockProvider } from './providers/mock.ts';
import type { Provider, ProviderItem } from './providers/types.ts';
import { createBridge, type LogFn } from './server.ts';

// Booking on the bridge (LB-12.4, LB-12.5, LB-12.7, LB-12.8, LB-12.9): the bridge only proposes.
// The calendar is the seeded one from a Friday: MON 9AM, MON 10AM and MON 10:30AM are the first open morning slots.
const calendar = calendarRequest(makeCalendar(new Date(2026, 11, 4)), []);
const T1 = 'I NEED TO SEE THE DOCTOR TOMORROW MORNING GA';
const OFFER = '(DEMO, NO AI MODEL) CLOSED WEEKENDS. OPEN TIMES: MON 9AM, MON 10AM OR MON 10:30AM. TYPE A TIME, YOUR NAME AND THE REASON GA';
const T2 = 'MON 9AM PLEASE. MY NAME IS SAM LEE AND IT IS FOR A COUGH GA';
const READ_BACK = 'BOOK MON 9AM FOR SAM LEE: COUGH. TYPE Y TO BOOK OR N GA';
const turn = (raw: string) => ({ raw, confidence: [...raw].map(() => 0.9), candidates: [] });
const body = (raw: string, extra: Partial<MediumRequest> = {}): MediumRequest => ({
  mode: 'attendant',
  task: 'reply',
  history: [],
  turn: turn(raw),
  orgProfile: 'Riverside Community Clinic',
  calendar,
  ...extra,
});
const afterOffer: MediumRequest['history'] = [
  { who: 'tty', text: T1 },
  { who: 'ai', text: OFFER },
];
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
async function start(log: LogFn = () => {}) {
  server = createBridge({ config: loadConfig({ MEDIUM_ENABLED: 'true' }), provider: new MockProvider({ ttftMs: 0, tokenMs: 0 }), log });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function post(base: string, b: unknown) {
  const res = await fetch(base + '/api/medium', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  if (!res.headers.get('content-type')?.includes('event-stream')) return { status: res.status, events: [] as MediumEvent[], json: (await res.json()) as { error: string } };
  return { status: res.status, events: new SseParser().push(await res.text()), json: null };
}

describe('booking with the mock provider (HTTP)', () => {
  it('health says booking is available', async () => {
    const base = await start();
    expect(await (await fetch(base + '/api/health')).json()).toEqual({ enabled: true, provider: 'mock', errands: true, booking: true });
  });
  it('LB-12.7: a request for an appointment gets at most three open times in one reply', async () => {
    const r = await post(await start(), body(T1));
    expect(kinds(r.events)).not.toContain('booking');
    expect(tokens(r.events)).toBe(OFFER);
    expect(OFFER.length).toBeLessThanOrEqual(140);
  });
  it('LB-12.8: slot, name and reason give repaired, booking and done, and no tokens', async () => {
    const r = await post(await start(), body(T2, { history: afterOffer }));
    expect(kinds(r.events)).toEqual(['repaired', 'booking', 'done']);
    expect(r.events[1]).toEqual({ event: 'booking', data: { slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' } });
    expect(done(r.events).reply).toBe(READ_BACK);
  });
  it('LB-12.4: a slot that is not open gets open times and no booking', async () => {
    const r = await post(await start(), body('BOOK MON 9:30AM. MY NAME IS SAM, FOR A COUGH GA'));
    expect(kinds(r.events)).not.toContain('booking');
    expect(tokens(r.events)).toBe('THAT TIME IS NOT OPEN. OPEN TIMES: MON 9AM, MON 10AM OR MON 10:30AM GA');
  });
  it('asks for the missing name and reason', async () => {
    const r = await post(await start(), body('BOOK MON 10AM GA'));
    expect(tokens(r.events)).toBe('(DEMO, NO AI MODEL) TO BOOK MON 10AM I NEED YOUR NAME AND THE REASON FOR THE VISIT GA');
  });
  it('LB-12.5: the guardrail runs first', async () => {
    const r = await post(await start(), body('BOOK MON 10AM FOR SAM LEE, I HAVE CHEST PAIN GA'));
    expect(kinds(r.events)).toEqual(['repaired', 'guardrail', 'done']);
    expect(done(r.events)).toMatchObject({ reply: EMERGENCY_MESSAGE, stop: true });
  });
  it('no booking without a calendar, and a calendar only in Auto-attendant mode', async () => {
    const base = await start();
    const r = await post(base, body(T2, { history: afterOffer, calendar: undefined }));
    expect(kinds(r.events)).not.toContain('booking');
    expect(tokens(r.events)).toMatch(/I CAN TAKE A MESSAGE FOR RIVERSIDE COMMUNITY CLINIC/);
    const bad = await post(base, body(T2, { mode: 'assistant' }));
    expect(bad.status).toBe(400);
    expect(bad.json?.error).toMatch(/calendar is only allowed in attendant mode/);
    expect((await post(base, body(T2, { calendar: { today: 'FRI', open: ['MON 9:15AM'] } }))).json?.error).toMatch(/^calendar.open/);
  });
  it('ordinary attendant turns are answered as before', async () => {
    const r = await post(await start(), body('WHAT TIME DO YOU OPEN GA'));
    expect(tokens(r.events)).toBe('(DEMO, NO AI MODEL) THANKS. I CAN TAKE A MESSAGE FOR RIVERSIDE COMMUNITY CLINIC. WHAT IS YOUR NAME GA');
  });
  it('LB-12.9: logs carry no name, reason or slot, and no state is kept between requests', async () => {
    const lines: unknown[] = [];
    const base = await start((e) => lines.push(e));
    const a = await post(base, body(T2, { history: afterOffer }));
    const b = await post(base, body(T2, { history: afterOffer }));
    expect(b.events).toEqual(a.events);
    const logged = JSON.stringify(lines);
    for (const secret of ['SAM', 'LEE', 'COUGH', 'MON', '9AM', 'DOCTOR']) expect(logged).not.toContain(secret);
    expect(lines).toHaveLength(2);
  });
});

/** A provider that yields a fixed script. */
function scripted(items: ProviderItem[], kind: Provider['booking'] | 'none' = 'tools'): Provider {
  return {
    name: 'scripted',
    booking: kind === 'none' ? undefined : kind,
    async *stream() {
      for (const it of items) yield it;
    },
  };
}
async function run(r: MediumRequest, provider: Provider) {
  const events: MediumEvent[] = [];
  let path = '';
  await runMediumTurn(r, { provider, maxTokens: 100, timeoutMs: 5000, onTiming: (t) => (path = t.path) }, (e) => events.push(e));
  return { events, path };
}

describe('booking items in the pipeline (any provider)', () => {
  it('a booking before any text still emits repaired first, and the timing path is booking', async () => {
    const { events, path } = await run(body(T2), scripted([{ booking: { slot: 'mon 9 am', name: 'Sam Lee', reason: 'a cough' } }]));
    expect(kinds(events)).toEqual(['repaired', 'booking', 'done']);
    expect(events[0]).toMatchObject({ data: { source: 'baseline' } });
    expect(events[1]).toEqual({ event: 'booking', data: { slot: 'MON 9AM', name: 'SAM LEE', reason: 'A COUGH' } });
    expect(path).toBe('booking');
  });
  it('unparsable arguments and a bad name get fixed replies', async () => {
    const bad = await run(body(T2), scripted(['REPAIRED: X\n', { booking: { invalid: true } }]));
    expect(tokens(bad.events)).toBe(BOOKING_NOT_SET_UP);
    const name = await run(body(T2), scripted([{ booking: { slot: 'MON 9AM', name: 'SAM 2', reason: 'COUGH' } }]));
    expect(done(name.events).reply).toBe('PLEASE TYPE YOUR NAME IN LETTERS, UP TO 30 CHARACTERS GA');
  });
  it('the guardrail on the model reading wins over a booking', async () => {
    const { events } = await run(body(T2), scripted(['REPAIRED: I HAVE CHEST PAIN\n', { booking: { slot: 'MON 9AM', name: 'SAM', reason: 'COUGH' } }]));
    expect(kinds(events)).toEqual(['repaired', 'guardrail', 'done']);
  });
  it('a booking after reply text is ignored', async () => {
    const { events } = await run(body('HELLO GA'), scripted(['REPAIRED: HELLO\n', 'REPLY: HELLO THERE ', 'GA', { booking: { slot: 'MON 9AM', name: 'SAM', reason: 'COUGH' } }]));
    expect(kinds(events)).not.toContain('booking');
    expect(done(events).reply).toBe('HELLO THERE GA');
  });
  it('bookings are ignored for providers without booking, outside Auto-attendant mode and without a calendar', async () => {
    const items: ProviderItem[] = ['REPAIRED: BOOK\n', { booking: { slot: 'MON 9AM', name: 'SAM', reason: 'COUGH' } }, 'REPLY: HELLO GA'];
    for (const [r, p] of [
      [body(T2), scripted(items, 'none')],
      [body(T2, { calendar: undefined }), scripted(items)],
      [body(T2, { mode: 'assistant', calendar: undefined }), scripted(items)],
      [body(T2, { task: 'repair' }), scripted(items)],
    ] as const) {
      const { events } = await run(r, p);
      expect(kinds(events)).not.toContain('booking');
    }
  });
});
