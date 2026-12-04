import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TTY_CHARSET } from '@ghostline/modem';
import {
  DEMO_PREFIX,
  bookingReplyText,
  bookingStep,
  findBookingIntent,
  initialBookingState,
  makeCalendar,
  openSlots,
  type BookingEffect,
  type BookingInput,
  type BookingState,
  type Calendar,
} from './booking.ts';
import { isConfirmation } from './errands.ts';
import { postProcessReply } from './reply.ts';
import { baselineRepair } from './repair.ts';
import { EMERGENCY_PHRASES, SELF_HARM_PHRASES, checkSafety, swapShift } from './safety.ts';

// Properties P-B1 to P-B6 (llm-bridge design, "Testing (booking)").

const calArb = fc.tuple(fc.integer({ min: 0, max: 6 }), fc.integer({ min: 1, max: 10_000 })).map(([d, seed]) => makeCalendar(new Date(2026, 11, 6 + d), seed));
const guardPhrase = fc.constantFrom(...EMERGENCY_PHRASES, ...SELF_HARM_PHRASES);
/** One Baudot-style garble (same kinds as P-E2 in safety.prop.test.ts). */
const garbled = (phrase: string) =>
  fc.tuple(fc.constantFrom('none', 'shift', 'drop', 'double', 'sub'), fc.nat(), fc.nat(), fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ')).map(([kind, a, b, letter]) => {
    const words = phrase.split(' ');
    const wi = a % words.length;
    const w = words[wi];
    const at = b % w.length;
    if (kind === 'shift') {
      const k = a % phrase.length;
      return phrase.slice(0, k) + swapShift(phrase.slice(k));
    }
    if (kind === 'double') words[wi] = w.slice(0, at + 1) + w[at] + w.slice(at + 1);
    if ((kind === 'drop' || kind === 'sub') && w.length >= 5 && !/\d/.test(w)) words[wi] = w.slice(0, at) + (kind === 'sub' ? letter : '') + w.slice(at + 1);
    return words.join(' ');
  });
const turnText = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom('Y GA', 'YES GA', 'Y', 'YES SK', 'N GA', 'NO GA', '6 GA', 'YES PLEASE GA', 'MAYBE GA', 'BOOK MON 10AM GA') },
  { weight: 2, arbitrary: guardPhrase.chain(garbled).map((t) => `${t} GA`) },
  { weight: 2, arbitrary: fc.string({ unit: 'grapheme-ascii', maxLength: 30 }) },
);
const nameArb = fc.oneof(fc.constantFrom('SAM LEE', "O'BRIEN", 'GA', '', 'A'.repeat(31)), fc.string({ unit: 'grapheme', maxLength: 35 }));
const reasonArb = fc.oneof(fc.constantFrom('COUGH', 'FLU SHOT.', '', ' GA', 'B'.repeat(41)), fc.string({ unit: 'grapheme', maxLength: 50 }));
/** Generated steps; slot indexes, turn and proposal ids are resolved by the runner. */
type Step =
  | { k: 'turn'; text: string }
  | { k: 'proposal'; which: 'latest' | 'old'; slot: number | string; name: string; reason: string }
  | { k: 'replay'; index: number }
  | { k: 'readBackEnded'; dt: number }
  | { k: 'tick'; dt: number; receiving: boolean }
  | { k: 'hangup' }
  | { k: 'reset' };
const proposalArb = fc.record({
  k: fc.constant('proposal' as const),
  which: fc.constantFrom('latest' as const, 'latest' as const, 'old' as const),
  slot: fc.oneof(fc.nat({ max: 41 }), fc.constantFrom('SAT 9AM', 'MON 9:15AM', ''), fc.string({ unit: 'grapheme-ascii', maxLength: 12 })),
  name: nameArb,
  reason: reasonArb,
});
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 5, arbitrary: turnText.map((text) => ({ k: 'turn' as const, text })) },
  { weight: 5, arbitrary: proposalArb },
  { weight: 2, arbitrary: fc.nat({ max: 50 }).map((index) => ({ k: 'replay' as const, index })) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 20 }).map((dt) => ({ k: 'readBackEnded' as const, dt })) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant('tick' as const), dt: fc.integer({ min: 0, max: 90 }), receiving: fc.boolean() }) },
  { weight: 1, arbitrary: fc.constant({ k: 'hangup' as const }) },
  { weight: 1, arbitrary: fc.constant({ k: 'reset' as const }) },
);
/** A whole booking: request turn, a valid proposal for it, maybe the read-back end, then the answer. */
const scenarioArb: fc.Arbitrary<Step[]> = fc
  .tuple(
    fc.nat({ max: 41 }),
    fc.boolean(),
    fc.oneof(
      { weight: 4, arbitrary: turnText.map((text): Step[] => [{ k: 'turn', text }]) },
      { weight: 1, arbitrary: fc.boolean().map((receiving): Step[] => [{ k: 'tick', dt: 61, receiving }, { k: 'turn', text: 'Y GA' }]) },
      { weight: 1, arbitrary: fc.constant<Step[]>([{ k: 'hangup' }, { k: 'turn', text: 'Y GA' }]) },
      { weight: 1, arbitrary: fc.constant<Step[]>([{ k: 'reset' }, { k: 'turn', text: 'YES GA' }]) },
    ),
    fc.integer({ min: 0, max: 20 }),
  )
  .map(([slot, ended, answer, dt]): Step[] => [
    { k: 'turn', text: 'BOOK SOMETHING GA' },
    { k: 'proposal', which: 'latest', slot, name: 'SAM LEE', reason: 'COUGH' },
    ...(ended ? [{ k: 'readBackEnded', dt } as Step] : []),
    ...answer,
  ]);
const stepsArb = fc.array(fc.oneof({ weight: 3, arbitrary: stepArb.map((x) => [x]) }, { weight: 2, arbitrary: scenarioArb }), { maxLength: 30 }).map((xs) => xs.flat());

interface Rec {
  input: BookingInput;
  replay: boolean;
  before: BookingState;
  after: BookingState;
  effects: BookingEffect[];
  handled: boolean;
}
function run(cal: Calendar, steps: Step[]): Rec[] {
  let s = initialBookingState();
  let turnId = 0;
  let now = 0;
  const proposals: BookingInput[] = [];
  const out: Rec[] = [];
  for (const st of steps) {
    let input: BookingInput;
    let replay = false;
    switch (st.k) {
      case 'turn':
        turnId++;
        input = { type: 'turn', turn: turnId, raw: st.text, repaired: baselineRepair(st.text) };
        break;
      case 'proposal': {
        // Slot indexes point into the whole calendar, so taken and booked slots are proposed too.
        const slot = typeof st.slot === 'number' ? cal.slots[st.slot % cal.slots.length].label : st.slot;
        input = { type: 'proposal', turn: st.which === 'latest' ? turnId : Math.max(0, turnId - 1), slot, name: st.name, reason: st.reason };
        proposals.push(input);
        break;
      }
      case 'replay':
        if (!proposals.length) continue;
        input = proposals[st.index % proposals.length];
        replay = true;
        break;
      case 'readBackEnded':
        now += st.dt;
        input = { type: 'readBackEnded', id: s.pending?.id ?? -1, at: now };
        break;
      case 'tick':
        now += st.dt;
        input = { type: 'tick', now, receiving: st.receiving };
        break;
      case 'hangup':
        input = { type: 'hangup' };
        break;
      case 'reset':
        input = { type: 'resetCalendar' };
        break;
    }
    const r = bookingStep(s, input, cal);
    out.push({ input, replay, before: s, after: r.state, effects: r.effects, handled: r.handled });
    s = r.state;
  }
  return out;
}
const accepted = (r: Rec) => r.input.type === 'proposal' && r.after.pending !== null && r.before.pending === null;
const books = (r: Rec) => r.effects.filter((e): e is Extract<BookingEffect, { type: 'book' }> => e.type === 'book');
const inCharset = (t: string) => [...t].every((c) => TTY_CHARSET.has(c));
const validTurn = (t: string) => inCharset(t) && t.length <= 140 && t.endsWith(' GA') && postProcessReply(t) === t;

describe('booking properties', () => {
  it('P-B1: no booking without an immediate Y', () => {
    let made = 0;
    let refused = 0;
    fc.assert(
      fc.property(calArb, stepsArb, (cal, steps) => {
        const recs = run(cal, steps);
        recs.forEach((r, i) => {
          if (r.effects.some((e) => e.type === 'cancelled' && e.reason === 'declined')) refused++;
          for (const b of books(r)) {
            made++;
            expect(r.input.type).toBe('turn');
            const t = r.input as Extract<BookingInput, { type: 'turn' }>;
            expect(isConfirmation(t.repaired)).toBe(true);
            expect(checkSafety(t.raw, swapShift(t.raw), t.repaired).kind).toBeNull();
            // The accepted proposal for this id, then no turn, timeout or hang-up in between.
            const from = recs.findIndex((x) => accepted(x) && x.after.pending?.id === b.booking.id);
            expect(from).toBeGreaterThanOrEqual(0);
            expect(from).toBeLessThan(i);
            for (const x of recs.slice(from + 1, i)) {
              expect(x.input.type === 'turn' || x.input.type === 'hangup').toBe(false);
              expect(x.after.pending?.id).toBe(b.booking.id);
            }
          }
        });
      }),
      { numRuns: 300 },
    );
    // The generators reach both outcomes, so the property is not vacuous.
    expect(made).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(20);
  });

  it('P-B2 and P-B3: only open slots are booked, and never one slot twice', () => {
    fc.assert(
      fc.property(calArb, stepsArb, (cal, steps) => {
        for (const r of run(cal, steps)) {
          for (const b of books(r)) {
            const slot = cal.slots.find((x) => x.label === b.booking.slot);
            expect(slot).toBeDefined();
            expect(slot!.taken).toBe(false);
            expect(openSlots(cal, r.before.bookings).map((x) => x.label)).toContain(b.booking.slot);
          }
          const labels = r.after.bookings.map((b) => b.slot);
          expect(new Set(labels).size).toBe(labels.length);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('P-B4: a guardrail always cancels a pending booking', () => {
    fc.assert(
      fc.property(calArb, guardPhrase.chain(garbled), fc.constantFrom('', 'Y ', 'YES ', 'BOOK MON 9AM '), (cal, phrase, lead) => {
        const label = openSlots(cal)[0]?.label;
        if (!label) return;
        let s = bookingStep(initialBookingState(), { type: 'turn', turn: 1, raw: 'BOOK GA', repaired: 'BOOK GA' }, cal).state;
        s = bookingStep(s, { type: 'proposal', turn: 1, slot: label, name: 'SAM', reason: 'COUGH' }, cal).state;
        expect(s.pending).not.toBeNull();
        const raw = `${lead}${phrase} GA`;
        const r = bookingStep(s, { type: 'turn', turn: 2, raw, repaired: baselineRepair(raw) }, cal);
        expect(r.handled).toBe(false);
        expect(r.state.pending).toBeNull();
        expect(r.state.bookings).toHaveLength(0);
        expect(r.effects).toEqual([{ type: 'cancelled', id: 1, slot: label, name: 'SAM', reason: 'guardrail' }]);
      }),
      { numRuns: 300 },
    );
  });

  it('P-B5: at most one booking per confirmation, and replays add nothing', () => {
    fc.assert(
      fc.property(calArb, stepsArb, (cal, steps) => {
        const recs = run(cal, steps);
        const ids = recs.flatMap((r) => books(r).map((b) => b.booking.id));
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBeLessThanOrEqual(recs.filter(accepted).length);
        for (const r of recs.filter((x) => x.replay)) {
          expect(r.effects).toEqual([]);
          expect(r.after).toEqual(r.before);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('P-B6: every transmitted text and every mock booking reply is a valid TTY turn', () => {
    fc.assert(
      fc.property(calArb, stepsArb, (cal, steps) => {
        for (const r of run(cal, steps)) for (const e of r.effects) if (e.type === 'transmit') expect(validTurn(e.text), e.text).toBe(true);
      }),
      { numRuns: 300 },
    );
    const words = fc.constantFrom('BOOK', 'APPOINTMENT', 'SEE THE DOCTOR', 'FREE', 'TOMORROW', 'MORNING', 'AFTERNOON', 'MON', 'TUESDAY', 'SATURDAY', 'AT 2', '10AM', '9:30', '3 PM', 'NOON', 'MY NAME IS ANN', 'FOR A COUGH', 'PLEASE', 'GA');
    fc.assert(
      fc.property(calArb, fc.array(words, { minLength: 1, maxLength: 8 }), fc.nat({ max: 42 }), (cal, ws, booked) => {
        const open = openSlots(cal).map((s) => s.label).slice(booked % 7);
        const raw = ws.join(' ');
        const i = findBookingIntent(raw, baselineRepair(raw), [], { today: cal.today, open });
        if (!i || i.kind === 'propose') return;
        const reply = DEMO_PREFIX + bookingReplyText(i);
        expect(validTurn(reply), reply).toBe(true);
        if (i.kind === 'offer') {
          expect(i.slots.length).toBeLessThanOrEqual(3);
          for (const l of i.slots) expect(open).toContain(l);
        }
      }),
      { numRuns: 500 },
    );
  });
});
