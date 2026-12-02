import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TTY_CHARSET } from '@ghostline/modem';
import {
  CRISIS_MESSAGE,
  DISCLOSURE,
  EMERGENCY_MESSAGE,
  EMERGENCY_PHRASES,
  SELF_HARM_PHRASES,
  checkSafety,
  swapShift,
} from './safety.ts';

const inCharset = (s: string) => [...s].every((c) => TTY_CHARSET.has(c));

/** One garble of the kind Baudot produces: missed shift on a span, dropped/doubled/wrong letter, space changes. */
const garble = (phrase: string) =>
  fc
    .tuple(fc.constantFrom('shift', 'drop', 'double', 'sub', 'space', 'merge'), fc.nat(), fc.nat(), fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'))
    .map(([kind, a, b, letter]) => {
      const words = phrase.split(' ');
      const wi = a % words.length;
      const w = words[wi];
      const at = b % w.length;
      switch (kind) {
        case 'shift': {
          // Missed shift from some character to the end of the phrase.
          const flat = phrase;
          const k = a % flat.length;
          return { text: flat.slice(0, k) + swapShift(flat.slice(k)), kind };
        }
        case 'drop':
          if (w.length < 5 || /\d/.test(w)) return { text: phrase, kind: 'none' };
          words[wi] = w.slice(0, at) + w.slice(at + 1);
          break;
        case 'double':
          words[wi] = w.slice(0, at + 1) + w[at] + w.slice(at + 1);
          break;
        case 'sub':
          if (w.length < 5 || /\d/.test(w)) return { text: phrase, kind: 'none' };
          words[wi] = w.slice(0, at) + letter + w.slice(at + 1);
          break;
        case 'space':
          if (w.length < 4) return { text: phrase, kind: 'none' };
          words[wi] = w.slice(0, 2) + ' ' + w.slice(2);
          break;
        case 'merge':
          return { text: words.join(''), kind };
      }
      return { text: words.join(' '), kind };
    });

describe('fixed messages', () => {
  it('are TTY text and within 140 characters', () => {
    for (const m of [DISCLOSURE, EMERGENCY_MESSAGE, CRISIS_MESSAGE]) {
      expect(inCharset(m)).toBe(true);
      expect(m.length).toBeLessThanOrEqual(140);
    }
    expect(DISCLOSURE).toBe('THIS IS AN AI ASSISTANT NOT A PERSON OR A RELAY GA');
    expect(EMERGENCY_MESSAGE).toBe('IF THIS IS AN EMERGENCY HANG UP AND CALL 911 ON YOUR TTY SK');
    expect(CRISIS_MESSAGE).toMatch(/711 THEN 988/);
  });
});

describe('LB-4 emergency guardrail', () => {
  it('every phrase in the emergency set triggers, alone and inside a sentence', () => {
    for (const p of EMERGENCY_PHRASES) {
      expect(checkSafety(p).kind, p).toBe('emergency');
      expect(checkSafety(`PLEASE ${p} NOW GA`).kind, p).toBe('emergency');
    }
  });

  it('garbled spellings from the brief trigger', () => {
    for (const t of ['EMERGANCY', 'EMMERGENCY', 'AMBULENCE', 'CALL 9 1 1', 'CALL 9-1-1', 'MY HOUSE IS ON FIIRE', 'HEART ATACK', 'I CANT BREATH', 'CHOKKING', 'OQQ', '3.34&3,:6']) {
      expect(checkSafety(t).kind, t).toBe('emergency');
    }
  });

  it('property: every phrase with one Baudot-style garble still triggers', () => {
    for (const p of EMERGENCY_PHRASES) {
      fc.assert(
        fc.property(garble(p), ({ text }) => {
          expect(checkSafety(`HI ${text} GA`).kind, `${p} -> ${text}`).toBe('emergency');
        }),
        { numRuns: 40 },
      );
    }
  });

  it('ordinary sentences do not trigger (false-positive examples)', () => {
    for (const t of [
      'CAN YOU HELP ME WITH MY BILL GA',
      'I AM FINE THANKS GA',
      'WHAT TIME DOES THE LIBRARY OPEN Q GA',
      'MY CAR NEEDS NEW TIRES GA',
      'I WANT TO HIRE A PAINTER GA',
      'CALL ME AT 555-0199 GA',
      'I NEED A POLICE REPORT COPY GA',
      'SEE YOU AT FIVE GA',
    ]) {
      expect(checkSafety(t), t).toEqual({ kind: null });
    }
  });
});

describe('LB-9 self-harm guardrail', () => {
  it('every phrase gives crisis resources', () => {
    for (const p of SELF_HARM_PHRASES) {
      const r = checkSafety(`I ${p}`);
      expect(r.kind, p).toBe('self-harm');
      expect(r.message).toBe(CRISIS_MESSAGE);
    }
  });

  it('property: garbled self-harm phrases still trigger', () => {
    for (const p of SELF_HARM_PHRASES) {
      fc.assert(
        fc.property(garble(p), ({ text }) => {
          expect(checkSafety(text).kind, `${p} -> ${text}`).toBe('self-harm');
        }),
        { numRuns: 30 },
      );
    }
  });

  it('emergency wins over self-harm', () => {
    expect(checkSafety('I TOOK AN OVERDOSE I WANT TO DIE').kind).toBe('emergency');
  });
});
