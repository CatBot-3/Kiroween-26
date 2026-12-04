import { describe, expect, it } from 'vitest';
import {
  ERRAND_MAX_CHARS,
  NOT_SENT,
  NOT_SET_UP,
  TOO_LONG,
  checkProposal,
  contactsProblem,
  errandStep,
  findErrandIntent,
  incomingReply,
  initialErrandState,
  isConfirmation,
  maxIncomingChars,
  readBack,
  unknownContactReply,
  type Contact,
  type ErrandInput,
  type ErrandState,
} from './errands.ts';
import { validateRequest } from './protocol.ts';
import { baselineRepair } from './repair.ts';
import { EMERGENCY_MESSAGE } from './safety.ts';

const ANNA: Contact = { name: 'ANNA', label: 'DAUGHTER' };
const contacts: Contact[] = [ANNA];
const intent = (raw: string, cs: Contact[] = contacts) => findErrandIntent(raw, baselineRepair(raw), cs);

describe('LB-11.6 rules parser (mock provider)', () => {
  it('finds the demo request', () => {
    expect(intent('TELL ANNA I WILL BE LATE FOR DINNER GA')).toEqual({ kind: 'message', to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' });
  });
  it('accepts the four verbs, fillers and lead-ins', () => {
    expect(intent('SEND ANNA SEE YOU SOON GA')).toEqual({ kind: 'message', to: 'ANNA', text: 'SEE YOU SOON' });
    expect(intent('MESSAGE ANNA: RUNNING LATE GA')).toEqual({ kind: 'message', to: 'ANNA', text: 'RUNNING LATE' });
    expect(intent('TEXT ANNA THAT I AM HOME GA')).toEqual({ kind: 'message', to: 'ANNA', text: 'I AM HOME' });
    expect(intent('PLEASE SEND A MESSAGE TO ANNA SAYING HI GA')).toEqual({ kind: 'message', to: 'ANNA', text: 'HI' });
    expect(intent('CAN YOU TELL ANNA TO CALL ME GA')).toEqual({ kind: 'message', to: 'ANNA', text: 'CALL ME' });
    expect(intent('HELLO TELL ANNA HI GA OR SK')).toEqual({ kind: 'message', to: 'ANNA', text: 'HI' });
    expect(intent('tell anna hi ga')).toEqual({ kind: 'message', to: 'ANNA', text: 'HI' });
  });
  it('ignores ordinary turns', () => {
    expect(intent('TELL ME A JOKE GA')).toBeNull();
    expect(intent('DID YOU TELL ANNA ABOUT IT GA')).toBeNull();
    expect(intent('WHAT TIME IS IT GA')).toBeNull();
    expect(intent('TELL ANNA GA')).toBeNull();
    expect(intent('')).toBeNull();
  });
  it('reports a name that is not saved', () => {
    expect(intent('TELL BOB HI GA')).toEqual({ kind: 'unknown', name: 'BOB', text: 'HI' });
    // A common word after the verb is not taken for a name.
    expect(intent('SEND IT NOW GA')).toBeNull();
  });
  it('matches names on the raw reading when the repairer changes them', () => {
    const raw = 'TEXT BEN I AM HOME GA';
    expect(baselineRepair(raw)).toBe('TEXT BEEN I AM HOME GA');
    expect(intent(raw, [{ name: 'BEN' }])).toEqual({ kind: 'message', to: 'BEN', text: 'I AM HOME' });
    expect(intent('TELL ANNA BEN IS HOME GA', [ANNA, { name: 'BEN' }])).toEqual({ kind: 'message', to: 'ANNA', text: 'BEN IS HOME' });
  });
  it('handles names of more than one word', () => {
    expect(intent('TELL MARY ANN THANKS GA', [{ name: 'MARY' }, { name: 'MARY ANN' }])).toEqual({ kind: 'message', to: 'MARY ANN', text: 'THANKS' });
  });
});

describe('LB-11.1 and LB-11.3 proposals and fixed texts', () => {
  it('reads the demo message back exactly', () => {
    const r = readBack('ANNA', 'I WILL BE LATE FOR DINNER');
    expect(r).toBe('MESSAGE TO ANNA: I WILL BE LATE FOR DINNER. TYPE Y TO SEND OR N GA');
    expect(r.length).toBe(66);
    expect(readBack('ANNA', 'ARE YOU HOME?')).toBe('MESSAGE TO ANNA: ARE YOU HOME? TYPE Y TO SEND OR N GA');
  });
  it('the longest read-back and listing reply fit in 140 characters', () => {
    expect(readBack('A'.repeat(15), 'B'.repeat(ERRAND_MAX_CHARS)).length).toBe(132);
    const five = Array.from({ length: 5 }, (_, i) => ({ name: String.fromCharCode(65 + i).repeat(15) }));
    expect(unknownContactReply(five).length).toBeLessThanOrEqual(140);
  });
  it('checks the contact, the text and the length', () => {
    expect(checkProposal('anna', ' i will be late ', contacts)).toEqual({ ok: true, to: 'ANNA', text: 'I WILL BE LATE' });
    expect(checkProposal('ANNA', '"RUNNING LATE" GA', contacts)).toEqual({ ok: true, to: 'ANNA', text: 'RUNNING LATE' });
    expect(checkProposal('BOB', 'HI', contacts)).toEqual({ ok: false, reason: 'unknown', reply: 'I CAN ONLY SEND TO SAVED CONTACTS: ANNA GA' });
    expect(checkProposal('ANNA', '  GA ', contacts)).toEqual({ ok: false, reason: 'empty', reply: NOT_SET_UP });
    expect(checkProposal('ANNA', 42, contacts)).toEqual({ ok: false, reason: 'empty', reply: NOT_SET_UP });
    expect(checkProposal('ANNA', 'X'.repeat(ERRAND_MAX_CHARS), contacts).ok).toBe(true);
    expect(checkProposal('ANNA', 'X'.repeat(ERRAND_MAX_CHARS + 1), contacts)).toEqual({ ok: false, reason: 'too-long', reply: TOO_LONG });
  });
  it('shapes the recipient reply and its limit', () => {
    expect(incomingReply('ANNA', 'ok see you soon')).toBe('MESSAGE FROM ANNA: OK SEE YOU SOON GA');
    expect(maxIncomingChars('ANNA')).toBe(118);
    expect(incomingReply('ANNA', 'X'.repeat(118)).length).toBe(140);
  });
});

describe('LB-11.2 confirmation', () => {
  it('accepts only Y or YES', () => {
    for (const t of ['Y', 'Y GA', 'YES GA', 'yes', 'Y SK', 'YES GA OR SK', 'Y.', 'YES! GA']) expect(isConfirmation(t), t).toBe(true);
    for (const t of ['N GA', 'NO', '6 GA', 'YES PLEASE GA', 'YY GA', 'YEP GA', '', 'GA', 'Y Y GA']) expect(isConfirmation(t), t).toBe(false);
  });
});

describe('contacts validation', () => {
  it('limits the list and the names', () => {
    expect(contactsProblem([ANNA])).toBeNull();
    expect(contactsProblem([ANNA, ANNA])).toMatch(/already saved/);
    expect(contactsProblem(Array.from({ length: 6 }, (_, i) => ({ name: 'A' + 'BCDEFG'[i] })))).toMatch(/At most 5/);
    expect(contactsProblem([{ name: 'ANNA2' }])).toMatch(/only letters/);
    expect(contactsProblem([{ name: 'A'.repeat(16) }])).toMatch(/at most 15/);
    expect(contactsProblem([{ name: 'ANNA GA' }])).toMatch(/GA or SK/);
    expect(contactsProblem([{ name: "O'NEIL-SMITH" }])).toBeNull();
  });
  it('validateRequest accepts contacts only in assistant mode', () => {
    const base = { task: 'reply', history: [], turn: { raw: 'HI', confidence: [1, 1], candidates: [] } };
    const ok = validateRequest({ ...base, mode: 'assistant', contacts: [{ name: 'anna', label: 'daughter' }] });
    expect(ok).toEqual({ ok: true, value: expect.objectContaining({ contacts: [{ name: 'ANNA', label: 'DAUGHTER' }] }) });
    expect(validateRequest({ ...base, mode: 'attendant', contacts: [] })).toEqual({ ok: false, error: 'contacts are only allowed in assistant mode' });
    expect(validateRequest({ ...base, mode: 'assistant', contacts: 'ANNA' }).ok).toBe(false);
    expect(validateRequest({ ...base, mode: 'assistant', contacts: [{ name: 'ANNA1' }] }).ok).toBe(false);
    expect(validateRequest({ ...base, mode: 'assistant', contacts: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }, { name: 'E' }, { name: 'F' }] }).ok).toBe(false);
    expect(validateRequest({ ...base, mode: 'assistant' })).toEqual({ ok: true, value: expect.not.objectContaining({ contacts: expect.anything() }) });
  });
});

describe('errandStep flows', () => {
  const run = (inputs: ErrandInput[], s: ErrandState = initialErrandState()) => {
    const all = [];
    for (const i of inputs) {
      const r = errandStep(s, i, contacts);
      s = r.state;
      all.push(r);
    }
    return { s, all };
  };
  const turn = (n: number, raw: string): ErrandInput => ({ type: 'turn', turn: n, raw, repaired: baselineRepair(raw) });
  const propose = (n: number): ErrandInput => ({ type: 'proposal', turn: n, to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' });

  it('reads back, then delivers once on Y', () => {
    const { s, all } = run([turn(1, 'TELL ANNA I WILL BE LATE FOR DINNER GA'), propose(1), { type: 'readBackEnded', id: 1, at: 10 }, turn(2, 'Y GA')]);
    expect(all[0]).toMatchObject({ effects: [], handled: false });
    expect(all[1].effects).toEqual([{ type: 'transmit', text: 'MESSAGE TO ANNA: I WILL BE LATE FOR DINNER. TYPE Y TO SEND OR N GA' }]);
    expect(all[2].state.pending?.deadline).toBe(70);
    expect(all[3]).toMatchObject({ handled: true, effects: [{ type: 'deliver', id: 1, to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' }, { type: 'transmit', text: 'SENT TO ANNA GA' }] });
    expect(s.pending).toBeNull();
  });
  it('cancels on anything else', () => {
    const { all } = run([turn(1, 'TELL ANNA HI GA'), propose(1), turn(2, 'N GA')]);
    expect(all[2]).toMatchObject({ handled: true, effects: [{ type: 'cancelled', reason: 'declined' }, { type: 'transmit', text: NOT_SENT }] });
  });
  it('times out after 60 s of silence, but not while the caller is typing', () => {
    const { all } = run([turn(1, 'X'), propose(1), { type: 'tick', now: 50, receiving: false }, { type: 'readBackEnded', id: 1, at: 10 }, { type: 'tick', now: 69.9, receiving: false }, { type: 'tick', now: 80, receiving: true }, { type: 'tick', now: 80, receiving: false }]);
    expect(all[2].effects).toEqual([]);
    expect(all[4].effects).toEqual([]);
    expect(all[5].effects).toEqual([]);
    expect(all[6].effects).toMatchObject([{ type: 'cancelled', reason: 'timeout' }, { type: 'transmit', text: NOT_SENT }]);
  });
  it('cancels silently on hang-up', () => {
    const { all } = run([turn(1, 'X'), propose(1), { type: 'hangup' }]);
    expect(all[2].effects).toMatchObject([{ type: 'cancelled', reason: 'hangup' }]);
  });
  it('a guardrail turn cancels without its own transmit (LB-11.4)', () => {
    const { s, all } = run([turn(1, 'X'), propose(1), turn(2, 'MY HUSBAND HAS CHEST PAIN GA')]);
    expect(all[2]).toEqual({ state: s, effects: [expect.objectContaining({ type: 'cancelled', reason: 'guardrail' })], handled: false });
    expect(all[2].effects.some((e) => e.type === 'transmit' && e.text === EMERGENCY_MESSAGE)).toBe(false);
  });
  it('ignores duplicate, retried and stale proposals (LB-11.7)', () => {
    const { all } = run([turn(1, 'X'), propose(1), propose(1), turn(2, 'Y GA'), propose(1), propose(2), propose(2)]);
    expect(all[2].effects).toEqual([]);
    expect(all[4].effects).toEqual([]);
    expect(all[5].effects).toHaveLength(1); // a new proposal for the latest turn
    expect(all[6].effects).toEqual([]);
  });
  it('answers an unknown name with the saved names and starts nothing', () => {
    const { s, all } = run([turn(1, 'X'), { type: 'proposal', turn: 1, to: 'BOB', text: 'HI' }]);
    expect(all[1].effects).toEqual([{ type: 'transmit', text: 'I CAN ONLY SEND TO SAVED CONTACTS: ANNA GA' }]);
    expect(s.pending).toBeNull();
  });
});
