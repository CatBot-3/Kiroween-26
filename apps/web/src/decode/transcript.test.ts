import { describe, expect, it } from 'vitest';
import type { TtyEvent } from '@ghostline/modem';
import { buildTranscript, formatTime, transcriptText } from './transcript.ts';

const ch = (char: string, t0: number, confidence = 1, shift: 'LTRS' | 'FIGS' = 'LTRS', code = 1): TtyEvent => ({
  kind: 'char', char, code, shift, t0, t1: t0 + 0.154, confidence,
});
const sh = (shift: 'LTRS' | 'FIGS', t0: number): TtyEvent => ({ kind: 'shift', shift, code: shift === 'LTRS' ? 31 : 27, t0, t1: t0 + 0.154, confidence: 1 });

describe('buildTranscript', () => {
  it('splits lines on CR LF (once) and on long gaps', () => {
    const t = buildTranscript([sh('LTRS', 0), ch('H', 0.2), ch('I', 0.4), ch('\r', 0.6), ch('\n', 0.8), ch('O', 1.0), ch('K', 4.0)]);
    expect(t.lines.map((l) => l.t0)).toEqual([0, 1.0, 4.0]);
    expect(transcriptText(t, 'clean')).toBe('HI\nO\nK');
  });

  it('marks low-confidence characters and keeps the alternate reading', () => {
    const t = buildTranscript([ch('E', 0, 0.3), ch('E', 0.2, 0.9)]);
    expect(t.lowCount).toBe(1);
    const first = t.lines[0].items[0];
    expect(first.kind === 'char' && first.c.low && first.c.alt).toBe('3');
  });

  it('raw view shows times, shift codes and framing errors; clean view text only', () => {
    const t = buildTranscript([sh('FIGS', 65), ch('1', 65.2, 1, 'FIGS', 23), { kind: 'framing-error', t0: 65.4 }]);
    expect(transcriptText(t, 'raw')).toBe('1:05  [FIGS]1[?]');
    expect(transcriptText(t, 'clean')).toBe('1');
    expect(t.errorCount).toBe(1);
  });

  it('drops NUL and BEL from the text', () => {
    expect(transcriptText(buildTranscript([ch('A', 0), ch('\u0000', 0.2), ch('\u0007', 0.4)]), 'clean')).toBe('A');
  });

  it('formats m:ss', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(61.9)).toBe('1:01');
    expect(formatTime(600)).toBe('10:00');
  });
});
