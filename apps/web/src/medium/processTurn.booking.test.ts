import { describe, expect, it, vi } from 'vitest';
import {
  BOOKING_NOT_SET_UP,
  EMERGENCY_MESSAGE,
  bookingStep,
  calendarRequest,
  formatSse,
  initialBookingState,
  makeCalendar,
  SseParser,
  type BookingEffect,
  type MediumEvent,
  type MediumRequest,
  type RxChar,
} from '@ghostline/medium';
import { BOOKING_CALL, firstOfferedSlot } from './bookingCall.ts';
import type { MediumClient } from './client.ts';
import { processTurn, type BookingPort, type MediumRow, type TurnDeps } from './processTurn.ts';

// Booking in the browser pipeline (LB-12.2, 12.3, 12.5, 12.6): only the confirmation flow books.
const cal = makeCalendar(new Date(2026, 11, 4)); // Friday: MON 9AM is open
const READ_BACK = 'BOOK MON 9AM FOR SAM LEE: COUGH. TYPE Y TO BOOK OR N GA';
const T2 = BOOKING_CALL.details('MON 9AM');
const chars = (text: string, t = 1): Array<RxChar & { t1: number }> => [...text].map((ch, i) => ({ ch, code: 0, shift: 'LTRS', confidence: 0.9, t1: t + i * 0.165 }));
function bookingPort() {
  let s = initialBookingState();
  const effects: BookingEffect[] = [];
  const port: BookingPort = {
    calendar: () => calendarRequest(cal, s.bookings),
    step(input) {
      const r = bookingStep(s, input, cal);
      s = r.state;
      effects.push(...r.effects);
      return r;
    },
  };
  return { port, effects, state: () => s, booked: () => effects.filter((e) => e.type === 'book') };
}
function deps(port: BookingPort | undefined, events: MediumEvent[], over: Partial<TurnDeps> = {}) {
  const sent: string[] = [];
  const row: Partial<MediumRow> = {};
  const requests: MediumRequest[] = [];
  const stream = vi.fn(async (req: MediumRequest, onEvent: (e: MediumEvent) => void) => {
    requests.push(req);
    for (const e of new SseParser().push(events.map(formatSse).join(''))) onEvent(e);
  });
  const client: MediumClient = { health: async () => ({ enabled: true, provider: 'mock', errands: true, booking: true }), stream };
  const d: TurnDeps = {
    mode: 'attendant',
    orgProfile: 'Riverside Community Clinic',
    answered: true,
    available: true,
    history: [],
    client,
    send: async (t) => (sent.push(t), { start: 20 + sent.length, end: 30 + sent.length }),
    update: (p) => Object.assign(row, p),
    pushHistory: () => {},
    onEmergencyStop: vi.fn(),
    booking: port,
    ...over,
  };
  return { d, sent, row, stream, requests };
}
const BOOKING_EVENTS: MediumEvent[] = [
  { event: 'repaired', data: { text: T2, source: 'baseline' } },
  { event: 'booking', data: { slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' } },
  { event: 'token', data: { text: 'SHOULD NOT BE SENT ' } },
  { event: 'done', data: { reply: READ_BACK, stop: false } },
];
async function proposeDemo() {
  const b = bookingPort();
  const t = deps(b.port, BOOKING_EVENTS, { turnId: 1 });
  await processTurn(chars(T2), t.d);
  return { ...b, ...t };
}

describe('processTurn with booking', () => {
  it('LB-12.2: sends the open slots, transmits the browser-built read-back and ignores tokens', async () => {
    const { sent, row, requests, state, booked } = await proposeDemo();
    expect(requests[0].calendar?.today).toBe('FRI');
    expect(requests[0].calendar?.open).toContain('MON 9AM');
    expect(requests[0].contacts).toBeUndefined();
    expect(sent).toEqual([READ_BACK]);
    expect(row.status).toBe('booking-pending');
    expect(state().pending).toMatchObject({ slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH', deadline: 31 + 60 });
    expect(booked()).toEqual([]);
  });
  it('LB-12.3: Y books once, without a request, and the slot leaves the open list', async () => {
    const first = await proposeDemo();
    const t = deps(first.port, [], { turnId: 2 });
    await processTurn(chars('Y GA', 40), t.d);
    expect(t.stream).not.toHaveBeenCalled();
    expect(t.sent).toEqual(['BOOKED MON 9AM FOR SAM LEE GA']);
    expect(t.row.status).toBe('booking-booked');
    expect(first.booked()).toEqual([{ type: 'book', booking: { id: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' } }]);
    expect(first.port.calendar().open).not.toContain('MON 9AM');
    // The same answer again is an ordinary turn now: no second booking (LB-12.6).
    const again = deps(first.port, [{ event: 'done', data: { reply: 'OK GA', stop: false } }], { turnId: 3 });
    await processTurn(chars('Y GA', 50), again.d);
    expect(again.stream).toHaveBeenCalledTimes(1);
    expect(first.booked()).toHaveLength(1);
  });
  it('LB-12.3: anything else cancels with NOT BOOKED GA', async () => {
    const first = await proposeDemo();
    const t = deps(first.port, [], { turnId: 2 });
    await processTurn(chars('6 GA', 40), t.d);
    expect(t.stream).not.toHaveBeenCalled();
    expect(t.sent).toEqual(['NOT BOOKED GA']);
    expect(t.row.status).toBe('booking-cancelled');
    expect(first.booked()).toEqual([]);
  });
  it('LB-12.3: 60 s of silence after the read-back cancels, and a hang-up cancels silently', async () => {
    const first = await proposeDemo();
    expect(first.port.step({ type: 'tick', now: 90, receiving: false }).effects).toEqual([]);
    const r = first.port.step({ type: 'tick', now: 91, receiving: false });
    expect(r.effects).toContainEqual({ type: 'transmit', text: 'NOT BOOKED GA' });
    const second = await proposeDemo();
    expect(second.port.step({ type: 'hangup' }).effects).toEqual([{ type: 'cancelled', id: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'hangup' }]);
  });
  it('LB-12.5: an emergency while pending sends only the emergency message', async () => {
    const first = await proposeDemo();
    const t = deps(first.port, [], { turnId: 2 });
    await processTurn(chars('Y MY HUSBAND HAS CHEST PAIN GA', 40), t.d);
    expect(t.sent).toEqual([EMERGENCY_MESSAGE]);
    expect(t.stream).not.toHaveBeenCalled();
    expect(first.booked()).toEqual([]);
    expect(first.effects).toContainEqual(expect.objectContaining({ type: 'cancelled', reason: 'guardrail' }));
    expect(first.state().pending).toBeNull();
  });
  it('LB-12.6: a repeated booking event in one stream gives one read-back', async () => {
    const b = bookingPort();
    const t = deps(b.port, [BOOKING_EVENTS[0], BOOKING_EVENTS[1], BOOKING_EVENTS[1], BOOKING_EVENTS[3]], { turnId: 1 });
    await processTurn(chars(T2), t.d);
    expect(t.sent).toEqual([READ_BACK]);
  });
  it('without the booking flow a booking event never reads back a booking', async () => {
    const t = deps(undefined, BOOKING_EVENTS, { turnId: 1 });
    await processTurn(chars(T2), t.d);
    expect(t.requests[0].calendar).toBeUndefined();
    expect(t.sent).toEqual([BOOKING_NOT_SET_UP]);
  });
  it('no calendar is sent outside Auto-attendant mode, and a booking event there is not booked', async () => {
    const b = bookingPort();
    const t = deps(b.port, BOOKING_EVENTS, { turnId: 1, mode: 'assistant' });
    await processTurn(chars(T2), t.d);
    expect(t.requests[0].calendar).toBeUndefined();
    expect(b.state().pending).toBeNull();
  });
});

describe('scripted booking call', () => {
  it('picks the first open slot the AI named', () => {
    const open = ['MON 9AM', 'MON 10AM', 'MON 10:30AM', 'MON 1PM'];
    expect(firstOfferedSlot('(DEMO, NO AI MODEL) OPEN TIMES: MON 10AM, MON 9AM OR MON 10:30AM. TYPE A TIME GA', open)).toBe('MON 10AM');
    expect(firstOfferedSlot('WE HAVE MON 1:30PM OR MON 10:30AM GA', open)).toBe('MON 10:30AM');
    expect(firstOfferedSlot('NOTHING TODAY GA', open)).toBeNull();
  });
  it('its turns fit one TTY turn and pass the guardrails', () => {
    expect(BOOKING_CALL.details('WED 10:30AM').length).toBeLessThanOrEqual(140);
  });
});
