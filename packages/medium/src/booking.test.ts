import { describe, expect, it } from 'vitest';
import {
  BOOKING_NOT_SET_UP,
  DEMO_PREFIX,
  NAME_PROBLEM,
  NOT_BOOKED,
  NO_OPEN_TIMES,
  REASON_TOO_LONG,
  bookedReply,
  bookingReadBack,
  bookingReplyText,
  bookingStep,
  calendarRequest,
  checkBooking,
  findBookingIntent,
  findName,
  findReason,
  findSlots,
  initialBookingState,
  makeCalendar,
  mentionsBooking,
  openSlots,
  parseSlotLabel,
  slotNotOpenReply,
  SLOT_LABEL,
  timeLabel,
  type BookingState,
  type Calendar,
} from './booking.ts';
import { validateRequest } from './protocol.ts';
import { postProcessReply } from './reply.ts';
import { baselineRepair } from './repair.ts';
import { checkSafety } from './safety.ts';

// Examples for LB-12 (llm-bridge design, "Testing (booking)").
const FRI = new Date(2026, 11, 4);
const MON = new Date(2026, 11, 7);
const SUN = new Date(2026, 11, 6);
const cal = makeCalendar(FRI);
const open = openSlots(cal).map((s) => s.label);
const req = { today: cal.today, open };
const T1 = 'I NEED TO SEE THE DOCTOR TOMORROW MORNING GA';
const valid = (t: string) => t.length <= 140 && t.endsWith(' GA') && postProcessReply(t) === t;

describe('calendar', () => {
  it('labels times on a 12-hour clock', () => {
    expect([9 * 60, 9 * 60 + 30, 12 * 60, 15 * 60 + 30].map(timeLabel)).toEqual(['9AM', '9:30AM', '12PM', '3:30PM']);
    expect(parseSlotLabel('MON 3:30PM')).toEqual({ day: 'MON', minutes: 15 * 60 + 30 });
    expect(parseSlotLabel('MON 12PM')).toEqual({ day: 'MON', minutes: 12 * 60 });
    expect(parseSlotLabel('SAT 9AM')).toBeNull();
  });
  it('covers the next three weekdays, 14 slots a day, no same-day slots', () => {
    expect(cal.today).toBe('FRI');
    expect(cal.days).toEqual(['MON', 'TUE', 'WED']);
    expect(makeCalendar(MON).days).toEqual(['TUE', 'WED', 'THU']);
    expect(makeCalendar(SUN).days).toEqual(['MON', 'TUE', 'WED']);
    expect(cal.slots).toHaveLength(42);
    expect(cal.slots.every((s) => SLOT_LABEL.test(s.label) && s.label.length <= 11)).toBe(true);
  });
  it('takes the same slots for one seed whatever the date, and other slots for another seed', () => {
    const taken = (c: Calendar) => c.slots.map((s) => s.taken);
    expect(taken(makeCalendar(MON))).toEqual(taken(cal));
    expect(taken(makeCalendar(FRI, 7))).not.toEqual(taken(cal));
    const share = cal.slots.filter((s) => s.taken).length / cal.slots.length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.6);
  });
  it('keeps at least three open slots on the first morning with the default seed', () => {
    expect(findSlots(open, { day: cal.days[0], part: 'morning' })).toHaveLength(3);
  });
  it('removes booked slots from the open list and the request', () => {
    const first = open[0];
    expect(openSlots(cal, [{ slot: first }]).map((s) => s.label)).not.toContain(first);
    expect(calendarRequest(cal, [{ slot: first }]).open).not.toContain(first);
    expect(calendarRequest(cal, []).today).toBe('FRI');
  });
});

describe('fixed texts and checkBooking', () => {
  it('reads the booking back in one valid turn, even at the limits', () => {
    expect(bookingReadBack('MON 9AM', 'SAM LEE', 'COUGH')).toBe('BOOK MON 9AM FOR SAM LEE: COUGH. TYPE Y TO BOOK OR N GA');
    expect(bookingReadBack('MON 9AM', 'SAM LEE', 'IS IT A COLD?')).toBe('BOOK MON 9AM FOR SAM LEE: IS IT A COLD? TYPE Y TO BOOK OR N GA');
    const longest = bookingReadBack('WED 10:30AM', 'A'.repeat(30), 'B'.repeat(40));
    expect(longest.length).toBe(117);
    for (const t of [longest, bookedReply('WED 10:30AM', 'A'.repeat(30)), NOT_BOOKED, NAME_PROBLEM, REASON_TOO_LONG, BOOKING_NOT_SET_UP, NO_OPEN_TIMES]) expect(valid(t)).toBe(true);
  });
  it('accepts an open slot, cleans the name and reason, and normalizes the slot', () => {
    expect(checkBooking('mon 9 am', ' sam lee ', 'a cough GA', open)).toEqual({ ok: true, slot: 'MON 9AM', name: 'SAM LEE', reason: 'A COUGH' });
    expect(checkBooking('MON 9:00AM', "O'BRIEN", 'CHECKUP', open)).toMatchObject({ ok: true, slot: 'MON 9AM' });
  });
  it('lists open slots, the same day first, for a slot that is not open', () => {
    const r = checkBooking('MON 9:30AM', 'SAM', 'COUGH', open);
    expect(r).toEqual({ ok: false, problem: 'not-open', reply: 'THAT TIME IS NOT OPEN. OPEN TIMES: MON 9AM, MON 10AM OR MON 10:30AM GA' });
    expect(checkBooking('THU 9AM', 'SAM', 'COUGH', open)).toMatchObject({ problem: 'not-open' });
    expect(checkBooking(42, 'SAM', 'COUGH', open)).toMatchObject({ problem: 'not-open' });
    expect(slotNotOpenReply([])).toBe(NO_OPEN_TIMES);
  });
  it('asks again instead of cutting a name or reason', () => {
    expect(checkBooking('MON 9AM', 'A'.repeat(31), 'COUGH', open)).toMatchObject({ problem: 'name', reply: NAME_PROBLEM });
    expect(checkBooking('MON 9AM', 'SAM 2', 'COUGH', open)).toMatchObject({ problem: 'name' });
    expect(checkBooking('MON 9AM', 'GA', 'COUGH', open)).toMatchObject({ problem: 'name' });
    expect(checkBooking('MON 9AM', 'SAM', 'B'.repeat(41), open)).toMatchObject({ problem: 'too-long', reply: REASON_TOO_LONG });
    expect(checkBooking('MON 9AM', 'SAM', ' GA ', open)).toMatchObject({ problem: 'empty', reply: BOOKING_NOT_SET_UP });
    expect(checkBooking('MON 9AM', 'SAM', undefined, open)).toMatchObject({ problem: 'empty' });
  });
});

describe('rules parser (mock provider)', () => {
  it('runs the scripted booking call: offer, then propose', () => {
    const i1 = findBookingIntent(T1, baselineRepair(T1), [], req);
    expect(i1).toEqual({ kind: 'offer', slots: ['MON 9AM', 'MON 10AM', 'MON 10:30AM'], weekend: true, none: false });
    const reply = DEMO_PREFIX + bookingReplyText(i1 as Exclude<typeof i1, null | { kind: 'propose' }>);
    expect(reply).toBe('(DEMO, NO AI MODEL) CLOSED WEEKENDS. OPEN TIMES: MON 9AM, MON 10AM OR MON 10:30AM. TYPE A TIME, YOUR NAME AND THE REASON GA');
    expect(valid(reply)).toBe(true);
    const t2 = 'MON 9AM PLEASE. MY NAME IS SAM LEE AND IT IS FOR A COUGH GA';
    const hist = [{ who: 'tty', text: T1 }, { who: 'ai', text: reply }];
    // The repairer reads SAM as SAME; the name comes from the raw text.
    expect(findBookingIntent(t2, baselineRepair(t2), hist, req)).toEqual({ kind: 'propose', slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' });
    expect([T1, t2].map((t) => checkSafety(t, baselineRepair(t)).kind)).toEqual([null, null]);
  });
  it('reads TOMORROW as the next weekday, with no weekend note from Sunday to Thursday', () => {
    const mon = makeCalendar(MON);
    const r = findBookingIntent('BOOK AN APPOINTMENT TOMORROW AFTERNOON GA', '', [], calendarRequest(mon, []));
    expect(r).toMatchObject({ kind: 'offer', weekend: false });
    expect((r as { slots: string[] }).slots.every((l) => l.startsWith('TUE ') && parseSlotLabel(l)!.minutes >= 720)).toBe(true);
  });
  it('handles times: on several days, taken, with AT, and outside the hours', () => {
    // 10AM is open on MON, TUE and WED: an offer of those.
    expect(findBookingIntent('BOOK 10 AM GA', '', [], req)).toEqual({ kind: 'offer', slots: ['MON 10AM', 'TUE 10AM', 'WED 10AM'], weekend: false, none: false });
    // 9:30AM is taken every day: passed on, so the proposal check lists open times.
    expect(findBookingIntent('BOOK 9:30 GA', '', [], req)).toMatchObject({ kind: 'propose', slot: 'MON 9:30AM' });
    expect(findBookingIntent('BOOK TUESDAY AT 11 FOR A CHECKUP. MY NAME IS ANN GA', '', [], req)).toEqual({ kind: 'propose', slot: 'TUE 11AM', name: 'ANN', reason: 'CHECKUP' });
    expect(findBookingIntent('BOOK MON 5PM GA', '', [], req)).toMatchObject({ kind: 'propose', slot: 'MON 5PM' });
  });
  it('asks for what is missing, and takes the time from an earlier turn', () => {
    const r = findBookingIntent('BOOK MON 10AM GA', '', [], req);
    expect(r).toEqual({ kind: 'ask', slot: 'MON 10AM', missing: ['name', 'reason'] });
    const ask = DEMO_PREFIX + bookingReplyText(r as { kind: 'ask'; slot: string; missing: Array<'name' | 'reason'> });
    expect(ask).toBe('(DEMO, NO AI MODEL) TO BOOK MON 10AM I NEED YOUR NAME AND THE REASON FOR THE VISIT GA');
    const hist = [{ who: 'tty', text: 'BOOK MON 10AM GA' }, { who: 'ai', text: ask }];
    expect(findBookingIntent('MY NAME IS SAM LEE, ABOUT MY KNEE GA', '', hist, req)).toEqual({ kind: 'propose', slot: 'MON 10AM', name: 'SAM LEE', reason: 'MY KNEE' });
  });
  it('offers other times when none match, and says when nothing is open', () => {
    expect(findBookingIntent('ANY APPOINTMENT ON SATURDAY GA', '', [], req)).toMatchObject({ kind: 'offer', weekend: true });
    const noneOpen = findBookingIntent('BOOK GA', '', [], { today: 'FRI', open: [] });
    expect(noneOpen).toEqual({ kind: 'offer', slots: [], weekend: false, none: false });
    expect(bookingReplyText(noneOpen as { kind: 'offer'; slots: string[]; weekend: boolean; none: boolean })).toBe(NO_OPEN_TIMES);
  });
  it('leaves ordinary turns alone', () => {
    for (const t of ['WHAT TIME DO YOU OPEN GA', 'HELLO IS THIS THE CLINIC GA', 'MY NAME IS SAM LEE GA', 'CAN I LEAVE A MESSAGE FOR THE DOCTOR GA']) {
      expect(findBookingIntent(t, baselineRepair(t), [], req)).toBeNull();
    }
    // The mock's take-a-message reply asks for the name; that is not a booking.
    expect(findBookingIntent('MY NAME IS SAM GA', '', [{ who: 'ai', text: '(DEMO, NO AI MODEL) THANKS. I CAN TAKE A MESSAGE FOR X. WHAT IS YOUR NAME GA' }], req)).toBeNull();
  });
  it('finds names and reasons', () => {
    expect(findName('HI THIS IS MARIA GONZALEZ CALLING GA')).toBe('MARIA GONZALEZ');
    expect(findName("I'M JO-ANN O'NEIL. FOR A COLD")).toBe("JO-ANN O'NEIL");
    expect(findName('THIS IS URGENT')).toBe('URGENT');
    expect(findName('I AM SICK GA')).toBeNull();
    expect(findName('THIS IS FOR A COUGH')).toBeNull();
    expect(findReason('FOR A FLU SHOT. MY NAME IS SAM')).toBe('FLU SHOT');
    expect(findReason('FOR MY BACK AND MY NAME IS SAM')).toBe('MY BACK');
    expect(findReason('WHAT ABOUT TUESDAY')).toBeNull();
  });
  it('mentionsBooking sees booking words and times only', () => {
    expect(mentionsBooking('HELLO', 'I NEED AN APPOINTMENT')).toBe(true);
    expect(mentionsBooking('AT 10AM')).toBe(true);
    expect(mentionsBooking('WHAT ARE YOUR HOURS', 'THANKS BYE SK')).toBe(false);
  });
});

describe('bookingStep', () => {
  const step = (s: BookingState, input: Parameters<typeof bookingStep>[1]) => bookingStep(s, input, cal);
  const proposed = () => {
    let s = step(initialBookingState(), { type: 'turn', turn: 1, raw: 'BOOK', repaired: 'BOOK' }).state;
    const r = step(s, { type: 'proposal', turn: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' });
    s = r.state;
    return { s, r };
  };
  it('reads back, then books on Y and says so', () => {
    const { s, r } = proposed();
    expect(r.effects).toEqual([{ type: 'transmit', text: 'BOOK MON 9AM FOR SAM LEE: COUGH. TYPE Y TO BOOK OR N GA' }]);
    const y = step(s, { type: 'turn', turn: 2, raw: 'Y GA', repaired: 'Y GA' });
    expect(y.handled).toBe(true);
    expect(y.effects).toEqual([{ type: 'book', booking: { id: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' } }, { type: 'transmit', text: 'BOOKED MON 9AM FOR SAM LEE GA' }]);
    expect(y.state.bookings).toHaveLength(1);
    expect(openSlots(cal, y.state.bookings).map((x) => x.label)).not.toContain('MON 9AM');
  });
  it('cancels on N, on 6 (a lost LTRS) and on YES PLEASE', () => {
    for (const t of ['N GA', '6 GA', 'YES PLEASE GA']) {
      const r = step(proposed().s, { type: 'turn', turn: 2, raw: t, repaired: t });
      expect(r.effects.map((e) => e.type)).toEqual(['cancelled', 'transmit']);
      expect(r.effects[1]).toEqual({ type: 'transmit', text: NOT_BOOKED });
      expect(r.state.bookings).toHaveLength(0);
    }
  });
  it('lets a guardrail cancel without a NOT BOOKED and without handling the turn', () => {
    const r = step(proposed().s, { type: 'turn', turn: 2, raw: 'Y I HAVE CHEST PAIN GA', repaired: 'Y I HAVE CHEST PAIN GA' });
    expect(r.handled).toBe(false);
    expect(r.effects).toEqual([{ type: 'cancelled', id: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'guardrail' }]);
  });
  it('times out 60 s after the read-back, but not while the caller types, and hangs up silently', () => {
    let s = step(proposed().s, { type: 'readBackEnded', id: 1, at: 10 }).state;
    expect(step(s, { type: 'tick', now: 69, receiving: false }).effects).toEqual([]);
    expect(step(s, { type: 'tick', now: 80, receiving: true }).effects).toEqual([]);
    expect(step(s, { type: 'tick', now: 70, receiving: false }).effects.map((e) => e.type)).toEqual(['cancelled', 'transmit']);
    s = step(s, { type: 'hangup' }).state;
    expect(s.pending).toBeNull();
  });
  it('ignores a repeated or old proposal, and answers a bad one with a fixed text', () => {
    const { s } = proposed();
    expect(step(s, { type: 'proposal', turn: 1, slot: 'MON 10AM', name: 'X', reason: 'Y' }).effects).toEqual([]);
    const idle = step(initialBookingState(), { type: 'turn', turn: 1, raw: 'BOOK', repaired: 'BOOK' }).state;
    const bad = step(idle, { type: 'proposal', turn: 1, slot: 'MON 9:30AM', name: 'SAM', reason: 'COUGH' });
    expect(bad.state.pending).toBeNull();
    expect(bad.effects).toEqual([{ type: 'transmit', text: 'THAT TIME IS NOT OPEN. OPEN TIMES: MON 9AM, MON 10AM OR MON 10:30AM GA' }]);
    expect(step(bad.state, { type: 'proposal', turn: 1, slot: 'MON 9AM', name: 'SAM', reason: 'COUGH' }).effects).toEqual([]);
  });
  it('keeps a pending booking across a calendar reset and books it then', () => {
    const { s } = proposed();
    const r = step(step(s, { type: 'resetCalendar' }).state, { type: 'turn', turn: 2, raw: 'YES GA', repaired: 'YES GA' });
    expect(r.state.bookings).toHaveLength(1);
  });
  it('never books a slot that is no longer open', () => {
    const { s } = proposed();
    const taken: BookingState = { ...s, bookings: [{ id: 9, slot: 'MON 9AM', name: 'B', reason: 'C' }] };
    const r = step(taken, { type: 'turn', turn: 2, raw: 'Y GA', repaired: 'Y GA' });
    expect(r.effects).toEqual([{ type: 'cancelled', id: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'not-open' }, { type: 'transmit', text: 'SORRY MON 9AM IS NO LONGER OPEN. NOT BOOKED GA' }]);
    expect(r.state.bookings).toHaveLength(1);
  });
});

describe('protocol: calendar field', () => {
  const base = { mode: 'attendant', task: 'reply', history: [], turn: { raw: 'HI', confidence: [1, 1], candidates: [] } };
  it('accepts a calendar in attendant mode', () => {
    const r = validateRequest({ ...base, calendar: { today: 'FRI', open: ['MON 9AM', 'TUE 3:30PM'] } });
    expect(r.ok && r.value.calendar).toEqual({ today: 'FRI', open: ['MON 9AM', 'TUE 3:30PM'] });
    const without = validateRequest(base);
    expect(without.ok && 'calendar' in without.value).toBe(false);
  });
  it('rejects a calendar elsewhere or malformed, naming the field', () => {
    const bad = (calendar: unknown, mode = 'attendant') => {
      const r = validateRequest({ ...base, mode, calendar });
      return r.ok ? '' : r.error;
    };
    expect(bad({ today: 'FRI', open: [] }, 'assistant')).toMatch(/calendar is only allowed in attendant mode/);
    expect(bad({ today: 'FRIDAY', open: [] })).toMatch(/calendar.today/);
    expect(bad({ today: 'FRI', open: ['MON 9:15AM'] })).toMatch(/calendar.open/);
    expect(bad({ today: 'FRI', open: ['SAT 9AM'] })).toMatch(/calendar.open/);
    expect(bad({ today: 'FRI', open: Array.from({ length: 43 }, () => 'MON 9AM') })).toMatch(/at most 42/);
    expect(bad({ today: 'FRI', open: ['MON 9AM', 'MON 9AM'] })).toMatch(/more than once/);
    expect(bad([])).toMatch(/calendar must be an object/);
  });
});
