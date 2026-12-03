import { describe, expect, it } from 'vitest';
import { baselineRepair, buildRepairInput } from './repair.ts';
import { hybridRepair } from './hybrid.ts';
import type { RepairInput } from './repair.ts';

const input = (raw: string, lowAt?: [number, number], candidates: RepairInput['candidates'] = []): RepairInput => ({
  raw,
  confidence: [...raw].map((_, i) => (lowAt && i >= lowAt[0] && i < lowAt[1] ? 0.2 : 0.9)),
  candidates,
});

// Two letters swapped: two edits, so the rule repairer (one edit) cannot fix it.
const RAW = 'HELLO MY APPOINTMNET GA';
const SPAN: [number, number] = [9, 20];

describe('hybridRepair', () => {
  it('starts from the rule text: with nothing to accept it equals baselineRepair', () => {
    expect(baselineRepair(RAW)).toBe(RAW);
    const r = hybridRepair(input(RAW), RAW);
    expect(r).toEqual({ text: RAW, accepted: 0, rejected: 0 });
  });

  it('accepts a model word over a low-confidence token', () => {
    const r = hybridRepair(input(RAW, SPAN), 'HELLO MY APPOINTMENT GA');
    expect(r).toEqual({ text: 'HELLO MY APPOINTMENT GA', accepted: 1, rejected: 0 });
  });

  it('accepts a model word over a token inside a decoder candidate', () => {
    const r = hybridRepair(input(RAW, undefined, [{ start: 9, end: 20, alt: '?' }]), 'HELLO MY APPOINTMENT GA');
    expect(r.text).toBe('HELLO MY APPOINTMENT GA');
    expect(r.accepted).toBe(1);
  });

  it('rejects the same change without a candidate or low confidence', () => {
    const r = hybridRepair(input(RAW), 'HELLO MY APPOINTMENT GA');
    expect(r).toEqual({ text: RAW, accepted: 0, rejected: 1 });
  });

  it('does not let the model rewrite a word the decoder is not unsure about', () => {
    const r = hybridRepair(input(RAW, SPAN), 'HELLO ME APPOINTMENT GA');
    expect(r.text).toBe('HELLO MY APPOINTMENT GA');
    expect(r.rejected).toBe(1);
  });

  it('never changes a number, even where confidence is low', () => {
    const raw = 'MY NUMBER IS 4417 GA';
    const r = hybridRepair(input(raw, [13, 17]), 'MY NUMBER IS 4471 GA');
    expect(r).toEqual({ text: raw, accepted: 0, rejected: 1 });
  });

  it('never changes a time word or turns a token into GA or SK', () => {
    const raw = 'THANK YOU BYE SK';
    const r = hybridRepair(input(raw, [0, raw.length]), 'THANK YOU BYE GA');
    expect(r.text).toBe(raw);
    expect(r.accepted).toBe(0);
    const t = hybridRepair(input('SEE YOU AT 3 PM GA', [0, 18]), 'SEE YOU AT 3 AM GA');
    expect(t.text).toBe(baselineRepair('SEE YOU AT 3 PM GA'));
    expect(t.accepted).toBe(0);
  });

  it('keeps a known word even when the model prefers another', () => {
    const raw = 'THE BILL IS HERE GA';
    const r = hybridRepair(input(raw, [0, raw.length]), 'THE BELL IS HERE GA');
    expect(r.text).toBe(baselineRepair(raw));
    expect(r.accepted).toBe(0);
  });

  it('ignores a model answer whose tokens or separators differ from the raw text', () => {
    const all: [number, number] = [0, RAW.length];
    expect(hybridRepair(input(RAW, all), 'HELLO MY APPOINT MENT GA').accepted).toBe(0);
    expect(hybridRepair(input(RAW, all), 'HELLO MY APPOINTMENT').text).toBe(RAW);
    expect(hybridRepair(input(RAW, all), 'HELLO\nMY APPOINTMENT GA').text).toBe(RAW);
  });

  it('keeps the rule repair where the rules already fixed the text', () => {
    const raw = 'HELLO MY APPOINTMENT GA'.replace('APPOINTMENT', 'APPOINTMEN');
    const rule = baselineRepair(raw);
    const r = hybridRepair(input(raw, [0, raw.length]), 'HELLO MY SOMETHING GA');
    expect(r.text).toBe(rule);
    expect(r.accepted).toBe(0);
  });

  it('takes the decoder input that buildRepairInput makes, and an unchanged model answer changes nothing', () => {
    const chars = [...RAW].map((ch) => ({ ch, code: 1, shift: 'LTRS' as const, confidence: 0.9 }));
    const built = buildRepairInput(chars);
    expect(hybridRepair(built, RAW)).toEqual({ text: baselineRepair(RAW), accepted: 0, rejected: 0 });
  });

  it('keeps trailing whitespace of the rule text', () => {
    const raw = RAW + ' ';
    expect(hybridRepair(input(raw, SPAN), 'HELLO MY APPOINTMENT GA').text).toBe('HELLO MY APPOINTMENT GA ');
  });
});
