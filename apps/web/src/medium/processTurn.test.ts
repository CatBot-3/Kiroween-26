import { describe, expect, it, vi } from 'vitest';
import { CRISIS_MESSAGE, EMERGENCY_MESSAGE, formatSse, SseParser, type MediumEvent, type RxChar } from '@ghostline/medium';
import { decodeSamples, TTY_CHARSET, type CharEvent } from '@ghostline/modem';
import type { MediumClient } from './client.ts';
import { SIM_CALLERS } from './garbled.ts';
import { processTurn, type MediumRow, type TurnDeps } from './processTurn.ts';

const chars = (text: string, t = 1): Array<RxChar & { t1: number }> =>
  [...text].map((ch, i) => ({ ch, code: 0, shift: 'LTRS', confidence: 0.9, t1: t + i * 0.165 }));

function deps(over: Partial<TurnDeps> & { events?: MediumEvent[] } = {}) {
  const sent: string[] = [];
  const row: Partial<MediumRow> = {};
  const stream = vi.fn(async (_req, onEvent: (e: MediumEvent) => void) => {
    // Go through the wire format so the client sees what the bridge sends.
    const p = new SseParser();
    for (const e of p.push((over.events ?? []).map(formatSse).join(''))) onEvent(e);
  });
  const client: MediumClient = { health: async () => ({ enabled: true, provider: 'mock' }), stream };
  const d: TurnDeps = {
    mode: 'assistant',
    orgProfile: '',
    answered: true,
    available: true,
    history: [],
    client,
    send: async (t) => (sent.push(t), { start: 11 + sent.length * 0.1 }),
    update: (p) => Object.assign(row, p),
    pushHistory: () => {},
    onEmergencyStop: vi.fn(),
    ...over,
  };
  return { d, sent, row, stream };
}

describe('processTurn (browser Medium pipeline)', () => {
  it('LB-4.3: an emergency turn transmits the 911 message and never reaches the network', async () => {
    const { d, sent, stream, row } = deps();
    await processTurn(chars('MY HUSBAND HAS CHEST PUIN GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([EMERGENCY_MESSAGE]);
    expect(row.status).toBe('emergency');
    expect(d.onEmergencyStop).toHaveBeenCalled();
  });

  it('LB-9: self-harm turn sends crisis resources locally', async () => {
    const { d, sent, stream } = deps();
    await processTurn(chars('I WANT TO KILL MYSELF GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([CRISIS_MESSAGE]);
  });

  it('LB-5: when unavailable, nothing is sent anywhere', async () => {
    const { d, sent, stream, row } = deps({ available: false });
    await processTurn(chars('HELLO GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(row.status).toBe('error');
  });

  it('LB-2.2 / LB-1.2: tokens are transmitted as words complete, and the turn is valid TTY text', async () => {
    const events: MediumEvent[] = [
      { event: 'repaired', data: { text: 'HELLO' } },
      { event: 'token', data: { text: 'Sure, the' } },
      { event: 'token', data: { text: ' clinic 😀 opens at 9' } },
      { event: 'token', data: { text: ' AM' } },
      { event: 'done', data: { reply: 'SURE, THE CLINIC OPENS AT 9 AM GA', stop: false } },
    ];
    const { d, sent, row } = deps({ events });
    await processTurn(chars('WHEN DO YOU OPEN GA'), d);
    expect(sent.length).toBeGreaterThan(2);
    expect(sent[0]).toBe('SURE,');
    const all = sent.join('');
    expect(all).toBe('SURE, THE CLINIC OPENS AT 9 AM GA');
    for (const c of all) expect(TTY_CHARSET.has(c)).toBe(true);
    expect(row.repaired).toBe('HELLO');
    expect(row.firstToneSeconds).toBeGreaterThan(0);
  });

  it('assistant mode before "Answer as AI": repairs locally, sends nothing', async () => {
    const { d, sent, stream, row } = deps({ answered: false });
    await processTurn(chars('HELLO GA'), d);
    expect(stream).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(row.status).toBe('repaired');
  });

  it('helper mode: emergency is shown to the person, never transmitted', async () => {
    const { d, sent } = deps({ mode: 'helper' });
    await processTurn(chars('PLEASE CALL 911 GA'), d);
    expect(sent).toEqual([]);
  });

  it('the simulated emergency caller really decodes to text the guardrail catches', () => {
    const c = SIM_CALLERS.find((x) => x.id === 'emergency')!;
    const { samples, sampleRate } = c.render();
    const ev = decodeSamples(samples, { sampleRate }).filter((e): e is CharEvent => e.kind === 'char');
    const text = ev.map((e) => e.char).join('');
    expect(text).toContain('CHEST PUIN');
  });
});
