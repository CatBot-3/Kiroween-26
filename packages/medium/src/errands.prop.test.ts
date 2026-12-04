import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TTY_CHARSET } from '@ghostline/modem';
import {
  checkProposal,
  errandStep,
  incomingReply,
  initialErrandState,
  isConfirmation,
  maxIncomingChars,
  readBack,
  type Contact,
  type ErrandEffect,
  type ErrandInput,
  type ErrandState,
} from './errands.ts';
import { postProcessReply } from './reply.ts';
import { baselineRepair } from './repair.ts';
import { EMERGENCY_PHRASES, SELF_HARM_PHRASES, checkSafety, swapShift } from './safety.ts';

// Properties P-R1 to P-R4 (llm-bridge design, "Testing (errands)").

const nameArb = fc.stringMatching(/^[A-Z]{1,15}$/).filter((n) => n !== 'GA' && n !== 'SK');
const contactsArb = fc.uniqueArray(nameArb, { minLength: 1, maxLength: 5 }).map((ns) => ns.map((name): Contact => ({ name })));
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
  { weight: 4, arbitrary: fc.constantFrom('Y GA', 'YES GA', 'Y', 'YES SK', 'N GA', 'NO GA', '6 GA', 'YES PLEASE GA', 'MAYBE GA', 'TELL ANNA HI GA') },
  { weight: 2, arbitrary: guardPhrase.chain(garbled).map((t) => `${t} GA`) },
  { weight: 2, arbitrary: fc.string({ unit: 'grapheme-ascii', maxLength: 30 }) },
);

/** Generated steps; turn and proposal ids are resolved by the runner. */
type Step =
  | { k: 'turn'; text: string }
  | { k: 'proposal'; which: 'latest' | 'old'; to: number | string; text: string }
  | { k: 'replay'; index: number }
  | { k: 'readBackEnded'; dt: number }
  | { k: 'tick'; dt: number; receiving: boolean }
  | { k: 'hangup' };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 5, arbitrary: turnText.map((text) => ({ k: 'turn' as const, text })) },
  {
    weight: 5,
    arbitrary: fc.record({
      k: fc.constant('proposal' as const),
      which: fc.constantFrom('latest' as const, 'latest' as const, 'old' as const),
      to: fc.oneof(fc.nat({ max: 4 }), fc.string({ unit: 'grapheme-ascii', maxLength: 8 })),
      text: fc.oneof(fc.constantFrom('I WILL BE LATE FOR DINNER', 'HI', ''), fc.string({ unit: 'grapheme', maxLength: 100 })),
    }),
  },
  { weight: 2, arbitrary: fc.nat({ max: 50 }).map((index) => ({ k: 'replay' as const, index })) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 20 }).map((dt) => ({ k: 'readBackEnded' as const, dt })) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant('tick' as const), dt: fc.integer({ min: 0, max: 90 }), receiving: fc.boolean() }) },
  { weight: 1, arbitrary: fc.constant({ k: 'hangup' as const }) },
);

/** A whole errand: request turn, a valid proposal for it, maybe the read-back end, then the caller's answer. */
const scenarioArb: fc.Arbitrary<Step[]> = fc
  .tuple(
    fc.nat({ max: 4 }),
    fc.constantFrom('I WILL BE LATE FOR DINNER', 'HI', 'CALL ME'),
    fc.boolean(),
    fc.oneof(
      { weight: 4, arbitrary: turnText.map((text): Step[] => [{ k: 'turn', text }]) },
      { weight: 1, arbitrary: fc.boolean().map((receiving): Step[] => [{ k: 'tick', dt: 61, receiving }, { k: 'turn', text: 'Y GA' }]) },
      { weight: 1, arbitrary: fc.constant<Step[]>([{ k: 'hangup' }, { k: 'turn', text: 'Y GA' }]) },
    ),
    fc.integer({ min: 0, max: 20 }),
  )
  .map(([to, text, ended, answer, dt]): Step[] => [
    { k: 'turn', text: 'TELL SOMEONE SOMETHING GA' },
    { k: 'proposal', which: 'latest', to, text },
    ...(ended ? [{ k: 'readBackEnded', dt } as Step] : []),
    ...answer,
  ]);
const stepsArb = fc.array(fc.oneof({ weight: 3, arbitrary: stepArb.map((x) => [x]) }, { weight: 2, arbitrary: scenarioArb }), { maxLength: 25 }).map((xs) => xs.flat());

interface Rec {
  input: ErrandInput;
  replay: boolean;
  before: ErrandState;
  after: ErrandState;
  effects: ErrandEffect[];
  handled: boolean;
}

function run(contacts: Contact[], steps: Step[]): Rec[] {
  let s = initialErrandState();
  let turnId = 0;
  let now = 0;
  const proposals: ErrandInput[] = [];
  const out: Rec[] = [];
  for (const st of steps) {
    let input: ErrandInput;
    let replay = false;
    switch (st.k) {
      case 'turn':
        turnId++;
        input = { type: 'turn', turn: turnId, raw: st.text, repaired: baselineRepair(st.text) };
        break;
      case 'proposal': {
        const to = typeof st.to === 'number' ? (contacts[st.to % contacts.length]?.name ?? 'X') : st.to;
        input = { type: 'proposal', turn: st.which === 'latest' ? turnId : Math.max(0, turnId - 1), to, text: st.text };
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
    }
    const r = errandStep(s, input, contacts);
    out.push({ input, replay, before: s, after: r.state, effects: r.effects, handled: r.handled });
    s = r.state;
  }
  return out;
}

const accepted = (r: Rec) => r.input.type === 'proposal' && r.after.pending !== null && r.before.pending === null;
const inCharset = (t: string) => [...t].every((c) => TTY_CHARSET.has(c));
const shapeOk = (t: string) => inCharset(t) && t.length <= 140 && t.endsWith(' GA') && postProcessReply(t) === t;

describe('errand properties', () => {
  it('P-R1: no send without an immediate Y', () => {
    fc.assert(
      fc.property(contactsArb, stepsArb, (contacts, steps) => {
        const recs = run(contacts, steps);
        recs.forEach((r, k) => {
          for (const e of r.effects) {
            if (e.type !== 'deliver') continue;
            expect(r.input.type).toBe('turn');
            const t = r.input as Extract<ErrandInput, { type: 'turn' }>;
            expect(isConfirmation(t.repaired)).toBe(true);
            expect(checkSafety(t.raw, swapShift(t.raw), t.repaired).kind).toBeNull();
            // The step that accepted this proposal, and nothing but non-turn, non-cancelling steps in between.
            const j = recs.findIndex((x) => accepted(x) && x.after.pending?.id === e.id);
            expect(j).toBeGreaterThanOrEqual(0);
            expect(j).toBeLessThan(k);
            for (const between of recs.slice(j + 1, k)) {
              expect(between.input.type).not.toBe('turn');
              expect(between.input.type).not.toBe('hangup');
              expect(between.effects.some((x) => x.type === 'cancelled')).toBe(false);
            }
          }
        });
      }),
      { numRuns: 300 },
    );
  });

  it('P-R2: an emergency or self-harm phrase always cancels a pending errand', () => {
    fc.assert(
      fc.property(contactsArb, stepsArb, guardPhrase.chain(garbled), (contacts, steps, g) => {
        const recs = run(contacts, steps);
        let s = recs.length ? recs[recs.length - 1].after : initialErrandState();
        // Make sure an errand is pending: a fresh turn and an accepted proposal.
        s = errandStep(s, { type: 'turn', turn: s.turn + 1, raw: 'X', repaired: 'X' }, contacts).state;
        s = errandStep(s, { type: 'proposal', turn: s.turn, to: contacts[0].name, text: 'HI' }, contacts).state;
        expect(s.pending).not.toBeNull();
        const raw = `${g} GA`;
        const r = errandStep(s, { type: 'turn', turn: s.turn + 1, raw, repaired: baselineRepair(raw) }, contacts);
        expect(r.effects.some((e) => e.type === 'deliver'), raw).toBe(false);
        expect(r.effects).toEqual([expect.objectContaining({ type: 'cancelled', reason: 'guardrail' })]);
        expect(r.state.pending).toBeNull();
        expect(r.handled).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it('P-R3: never more than one send per confirmation, and replays change nothing', () => {
    fc.assert(
      fc.property(contactsArb, stepsArb, (contacts, steps) => {
        const recs = run(contacts, steps);
        const delivered = recs.flatMap((r) => r.effects.filter((e) => e.type === 'deliver').map((e) => (e as { id: number }).id));
        expect(new Set(delivered).size).toBe(delivered.length);
        expect(delivered.length).toBeLessThanOrEqual(recs.filter(accepted).length);
        for (const r of recs.filter((x) => x.replay)) {
          expect(r.effects).toEqual([]);
          expect(r.after).toEqual(r.before);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('P-R4: every errand text keeps the reply shape', () => {
    fc.assert(
      fc.property(contactsArb, stepsArb, (contacts, steps) => {
        for (const r of run(contacts, steps)) for (const e of r.effects) if (e.type === 'transmit') expect(shapeOk(e.text), e.text).toBe(true);
      }),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(contactsArb, fc.string({ unit: 'binary', maxLength: 120 }), fc.string({ unit: 'binary', maxLength: 200 }), (contacts, text, reply) => {
        const c = checkProposal(contacts[0].name, text, contacts);
        expect(shapeOk(c.ok ? readBack(c.to, c.text) : c.reply), JSON.stringify(text)).toBe(true);
        const name = contacts[0].name;
        const incoming = incomingReply(name, reply.slice(0, maxIncomingChars(name)));
        expect(shapeOk(incoming), JSON.stringify(reply)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
