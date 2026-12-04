import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TTY_CHARSET, normalizeForTty } from '@ghostline/modem';
import { PhraseChunker, ttyToSpeech } from './speech.ts';
import { parseSpoken, pauseReason } from './spoken.ts';

const ttyText = fc.string({ unit: fc.constantFrom(...[...TTY_CHARSET].filter((c) => c !== '\r')), maxLength: 80 });
const spokenText = fc.string({ unit: fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz ,.?'.split('')), maxLength: 60 });

describe('VM-1.2 ttyToSpeech', () => {
  it('expands TTY abbreviations and lowercases', () => {
    expect(ttyToSpeech('CAN I MOVE IT TO 3 PM? GA')).toBe('can i move it to 3 pm? go ahead');
    expect(ttyToSpeech('OIC THX U R GREAT Q')).toBe('oh I see thanks you are great question');
    expect(ttyToSpeech('PLS HD MY NBR MSG TMW CUL QQ TNX UR')).toBe(
      'please hold my number message tomorrow see you later question thanks your',
    );
    expect(ttyToSpeech('BYE SK')).toBe('bye end of call');
  });
  it('speaks X runs as a correction and keeps words containing X', () => {
    expect(ttyToSpeech('FRIDAY XXX THURSDAY')).toBe('friday correction thursday');
    expect(ttyToSpeech('FAX ME XX TEXT')).toBe('fax me correction text');
  });
  it('only whole words are expanded', () => {
    expect(ttyToSpeech('GAS SKY QUIT URGENT')).toBe('gas sky quit urgent');
  });
  it('property: output never keeps GA or SK as a word and has no uppercase TTY letters', () => {
    fc.assert(
      fc.property(ttyText, (s) => {
        const out = ttyToSpeech(s);
        expect(out).not.toMatch(/\b(?:ga|sk)\b/i);
        expect(out).not.toMatch(/\s{2}/);
        expect(out.replace(/\bI\b/g, '')).toBe(out.replace(/\bI\b/g, '').toLowerCase());
      }),
    );
  });
});

describe('VM-1.1 PhraseChunker', () => {
  it('releases the phrase once after a 1 s quiet gap', () => {
    const c = new PhraseChunker();
    let t = 0;
    for (const ch of 'HELLO GA') c.push(ch, (t += 0.15));
    expect(c.due(t + 0.5)).toBeNull();
    expect(c.due(t + 1.0)).toBe('HELLO GA');
    expect(c.due(t + 3)).toBeNull();
  });
  it('ignores blank text', () => {
    const c = new PhraseChunker();
    c.push(' ', 0);
    c.push('\n', 0.1);
    expect(c.due(5)).toBeNull();
  });
  it('property: never releases while characters keep arriving faster than the gap', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.01, max: 0.99, noNaN: true }), { minLength: 1, maxLength: 40 }), (gaps) => {
        const c = new PhraseChunker(1.0);
        let t = 0;
        for (const g of gaps) {
          c.push('A', t);
          t += g;
          expect(c.due(t)).toBeNull();
        }
        expect(c.due(t + 1.0)).toBe('A'.repeat(gaps.length));
      }),
    );
  });
});

describe('VM-2.2/2.3 parseSpoken', () => {
  it('turns a trailing "go ahead" into GA', () => {
    expect(parseSpoken('Yes, 3 PM Friday works. Go ahead.')).toEqual({ text: 'Yes, 3 PM Friday works.', end: 'GA' });
    expect(parseSpoken('What can I do for you? Go ahead.')).toEqual({ text: 'What can I do for you?', end: 'GA' });
    expect(parseSpoken('sure go ahead')).toEqual({ text: 'sure', end: 'GA' });
    expect(parseSpoken('Go ahead')).toEqual({ text: '', end: 'GA' });
  });
  it('turns "stop keying" or "end the call" into SK', () => {
    expect(parseSpoken('Bye, stop keying.')).toEqual({ text: 'Bye', end: 'SK' });
    expect(parseSpoken('thanks bye end the call')).toEqual({ text: 'thanks bye', end: 'SK' });
  });
  it('leaves "go ahead" in the middle alone', () => {
    expect(parseSpoken('go ahead and book it')).toEqual({ text: 'go ahead and book it', end: null });
  });
  it('maps spoken punctuation', () => {
    expect(parseSpoken('is that ok question mark')).toEqual({ text: 'is that ok?', end: null });
    expect(parseSpoken('yes comma friday period')).toEqual({ text: 'yes, friday.', end: null });
  });
  it('property: text never ends with a turn command and stays sendable', () => {
    fc.assert(
      fc.property(spokenText, fc.constantFrom('', ' go ahead', ' Go ahead.', ' stop keying', ' end the call!'), (body, tail) => {
        const r = parseSpoken(body + tail);
        expect(r.text).not.toMatch(/go\s*ahead[\s,.;:!?-]*$/i);
        expect(r.text).toBe(r.text.trim());
        expect(normalizeForTty(r.text).dropped).toEqual([]);
        if (tail) expect(r.end).not.toBeNull();
      }),
    );
  });
});

describe('VM-3.1 pauseReason', () => {
  it('prioritises sending, then caller tones, then reading', () => {
    expect(pauseReason({ sending: true, receivingTones: true, reading: true })).toBe('sending');
    expect(pauseReason({ sending: false, receivingTones: true, reading: true })).toBe('caller');
    expect(pauseReason({ sending: false, receivingTones: false, reading: true })).toBe('reading');
    expect(pauseReason({ sending: false, receivingTones: false, reading: false })).toBeNull();
  });
});
