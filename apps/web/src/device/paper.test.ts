import { describe, expect, it } from 'vitest';
import type { Turn } from '../audio/turns.ts';
import { displayCells, displayTail, paperState, wrapLines } from './paper.ts';

const turn = (id: number, who: Turn['who'], text: string, open = false): Turn => ({ id, who, text, t0: id, open });

describe('printer paper (tty-3d T3-6.2)', () => {
  it('wraps at 24 columns on word boundaries', () => {
    const lines = wrapLines('HELLO THIS IS SAM CALLING ABOUT MY APPOINTMENT ON FRIDAY GA');
    expect(lines).toEqual(['HELLO THIS IS SAM', 'CALLING ABOUT MY', 'APPOINTMENT ON FRIDAY GA']);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(24);
  });

  it('divides a word longer than a line', () => {
    const lines = wrapLines('OK ABCDEFGHIJKLMNOPQRSTUVWXYZ0123 GA');
    expect(lines.every((l) => l.length <= 24)).toBe(true);
    expect(lines.join('').replace(/ /g, '')).toBe('OKABCDEFGHIJKLMNOPQRSTUVWXYZ0123GA');
  });

  it('keeps explicit newlines as line feeds', () => {
    expect(wrapLines('ONE\nTWO')).toEqual(['ONE', 'TWO']);
  });

  it('prints the caller in capitals and you in lowercase, a new line per turn', () => {
    const p = paperState([turn(1, 'them', 'HELLO GA'), turn(2, 'us', 'HI SAM GA')]);
    expect(p.lines).toEqual([
      { who: 'them', text: 'HELLO GA' },
      { who: 'us', text: 'hi sam ga' },
    ]);
    expect(p.pending).toBe('');
  });

  it('holds the partial line of an open turn until it fills or the turn closes', () => {
    const open = paperState([turn(1, 'them', 'HELLO THIS IS SAM CALLING', true)]);
    expect(open.lines.map((l) => l.text)).toEqual(['HELLO THIS IS SAM']);
    expect(open.pending).toBe('CALLING');
  });

  it('does not print the queued part of a reply that is still being sent', () => {
    const t = [turn(1, 'them', 'HELLO GA'), turn(2, 'us', 'YES 3 PM FRIDAY IS BOOKED GA')];
    const sending = paperState(t, 'IS BOOKED GA'.length);
    expect(sending.lines.map((l) => l.text)).toEqual(['HELLO GA']);
    expect(sending.pending).toBe('yes 3 pm friday');
    expect(paperState(t, 0).lines.map((l) => l.text)).toEqual(['HELLO GA', 'yes 3 pm friday is', 'booked ga']);
  });
});

describe('display tail (tty-3d T3-6.1)', () => {
  it('shows the last 20 characters of both directions', () => {
    const t = [turn(1, 'them', 'HELLO THIS IS SAM GA'), turn(2, 'us', 'HI SAM GA')];
    const s = displayTail(t);
    expect(s).toHaveLength(20);
    expect(s.endsWith('HI SAM GA')).toBe(true);
  });

  it('hides characters that have not been sent yet', () => {
    const t = [turn(1, 'us', 'BYE SK')];
    expect(displayTail(t, 2)).toBe('BYE ');
  });

  it('fills all 20 cells with the last 20 characters, and shows a cursor only while there is room', () => {
    const full = displayCells('HELLO THIS IS SAM GA', true);
    expect(full).toBe('HELLO THIS IS SAM GA');
    expect(displayCells('XX HELLO THIS IS SAM GA', true)).toBe('HELLO THIS IS SAM GA');
    expect(displayCells('HI', true)).toBe('                 HI_');
    expect(displayCells('', true)).toBe('                   _');
    expect(displayCells('HELLO', false)).toBe(' '.repeat(20));
    for (const s of ['', 'A', 'HELLO THIS IS SAM GA', 'X'.repeat(40)]) expect(displayCells(s, true)).toHaveLength(20);
  });
});
