import { describe, expect, it, vi } from 'vitest';
import {
  EMERGENCY_MESSAGE,
  NOT_SET_UP,
  errandStep,
  formatSse,
  initialErrandState,
  SseParser,
  type Contact,
  type ErrandEffect,
  type MediumEvent,
  type MediumRequest,
  type RxChar,
} from '@ghostline/medium';
import type { MediumClient } from './client.ts';
import { processTurn, type ErrandPort, type MediumRow, type TurnDeps } from './processTurn.ts';

// Errands in the browser pipeline (LB-11.1, 11.2, 11.4, 11.7): only the confirmation flow sends.

const READ_BACK = 'MESSAGE TO ANNA: I WILL BE LATE FOR DINNER. TYPE Y TO SEND OR N GA';
const contacts: Contact[] = [{ name: 'ANNA', label: 'DAUGHTER' }];
const chars = (text: string, t = 1): Array<RxChar & { t1: number }> => [...text].map((ch, i) => ({ ch, code: 0, shift: 'LTRS', confidence: 0.9, t1: t + i * 0.165 }));

function errandPort() {
  let s = initialErrandState();
  const effects: ErrandEffect[] = [];
  const port: ErrandPort = {
    contacts,
    step(input) {
      const r = errandStep(s, input, contacts);
      s = r.state;
      effects.push(...r.effects);
      return r;
    },
  };
  return { port, effects, state: () => s, delivered: () => effects.filter((e) => e.type === 'deliver') };
}

function deps(port: ErrandPort | undefined, events: MediumEvent[], over: Partial<TurnDeps> = {}) {
  const sent: string[] = [];
  const row: Partial<MediumRow> = {};
  const requests: MediumRequest[] = [];
  const stream = vi.fn(async (req: MediumRequest, onEvent: (e: MediumEvent) => void) => {
    requests.push(req);
    for (const e of new SseParser().push(events.map(formatSse).join(''))) onEvent(e);
  });
  const client: MediumClient = { health: async () => ({ enabled: true, provider: 'mock', errands: true }), stream };
  const d: TurnDeps = {
    mode: 'assistant',
    orgProfile: '',
    answered: true,
    available: true,
    history: [],
    client,
    send: async (t) => (sent.push(t), { start: 20 + sent.length, end: 30 + sent.length }),
    update: (p) => Object.assign(row, p),
    pushHistory: () => {},
    onEmergencyStop: vi.fn(),
    errands: port,
    ...over,
  };
  return { d, sent, row, stream, requests };
}

const ERRAND_EVENTS: MediumEvent[] = [
  { event: 'repaired', data: { text: 'TELL ANNA I WILL BE LATE FOR DINNER GA', source: 'baseline' } },
  { event: 'errand', data: { to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' } },
  { event: 'token', data: { text: 'SHOULD NOT BE SENT ' } },
  { event: 'done', data: { reply: READ_BACK, stop: false } },
];

async function proposeDemo() {
  const e = errandPort();
  const t = deps(e.port, ERRAND_EVENTS, { turnId: 1 });
  await processTurn(chars('TELL ANNA I WILL BE LATE FOR DINNER GA'), t.d);
  return { ...e, ...t };
}

describe('processTurn with errands', () => {
  it('LB-11.1: sends contacts, transmits the browser-built read-back and ignores tokens', async () => {
    const { sent, row, requests, state, delivered } = await proposeDemo();
    expect(requests[0].contacts).toEqual(contacts);
    expect(sent).toEqual([READ_BACK]);
    expect(row.status).toBe('errand-pending');
    expect(state().pending).toMatchObject({ to: 'ANNA', text: 'I WILL BE LATE FOR DINNER', deadline: 31 + 60 });
    expect(delivered()).toEqual([]);
  });
  it('LB-11.2: Y delivers once, without a request', async () => {
    const first = await proposeDemo();
    const t = deps(first.port, [], { turnId: 2 });
    await processTurn(chars('Y GA', 40), t.d);
    expect(t.stream).not.toHaveBeenCalled();
    expect(t.sent).toEqual(['SENT TO ANNA GA']);
    expect(t.row.status).toBe('errand-sent');
    expect(first.delivered()).toEqual([{ type: 'deliver', id: 1, to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' }]);
    // The same answer again is an ordinary turn now: no second delivery (LB-11.7).
    const again = deps(first.port, [{ event: 'done', data: { reply: 'OK GA', stop: false } }], { turnId: 3 });
    await processTurn(chars('Y GA', 50), again.d);
    expect(first.delivered()).toHaveLength(1);
  });
  it('LB-11.2: anything else cancels with NOT SENT GA', async () => {
    const first = await proposeDemo();
    const t = deps(first.port, [], { turnId: 2 });
    await processTurn(chars('N GA', 40), t.d);
    expect(t.stream).not.toHaveBeenCalled();
    expect(t.sent).toEqual(['NOT SENT GA']);
    expect(t.row.status).toBe('errand-cancelled');
    expect(first.delivered()).toEqual([]);
  });
  it('LB-11.4: an emergency while pending sends only the emergency message', async () => {
    const first = await proposeDemo();
    const t = deps(first.port, [], { turnId: 2 });
    await processTurn(chars('MY HUSBAND HAS CHEST PAIN GA', 40), t.d);
    expect(t.sent).toEqual([EMERGENCY_MESSAGE]);
    expect(t.stream).not.toHaveBeenCalled();
    expect(first.delivered()).toEqual([]);
    expect(first.effects).toContainEqual(expect.objectContaining({ type: 'cancelled', reason: 'guardrail' }));
    expect(first.state().pending).toBeNull();
  });
  it('LB-11.7: a repeated errand event in one stream gives one read-back', async () => {
    const e = errandPort();
    const t = deps(e.port, [ERRAND_EVENTS[0], ERRAND_EVENTS[1], ERRAND_EVENTS[1], ERRAND_EVENTS[3]], { turnId: 1 });
    await processTurn(chars('TELL ANNA I WILL BE LATE FOR DINNER GA'), t.d);
    expect(t.sent).toEqual([READ_BACK]);
  });
  it('without the errand flow an errand event never reads back a message', async () => {
    const t = deps(undefined, ERRAND_EVENTS, { turnId: 1 });
    await processTurn(chars('TELL ANNA I WILL BE LATE FOR DINNER GA'), t.d);
    expect(t.requests[0].contacts).toBeUndefined();
    expect(t.sent).toEqual([NOT_SET_UP]);
  });
  it('no contacts are sent outside Assistant mode', async () => {
    const e = errandPort();
    const t = deps(e.port, [{ event: 'done', data: { reply: 'OK GA', stop: false } }], { turnId: 1, mode: 'attendant' });
    await processTurn(chars('TELL ANNA HI GA'), t.d);
    expect(t.requests[0].contacts).toBeUndefined();
  });
});
