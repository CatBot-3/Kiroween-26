import { describe, expect, it } from 'vitest';
import { EMERGENCY_MESSAGE, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { runMediumTurn } from './pipeline.ts';
import type { Provider } from './providers/types.ts';

// Two letters swapped: two edits, so the rule repair leaves it and a model word could fix it.
const RAW = 'HELLO MY APPOINTMNET GA';
const FIXED = 'HELLO MY APPOINTMENT GA';

const req = (lowAt?: [number, number]): MediumRequest => ({
  mode: 'helper',
  task: 'repair',
  history: [],
  turn: { raw: RAW, confidence: [...RAW].map((_, i) => (lowAt && i >= lowAt[0] && i < lowAt[1] ? 0.2 : 0.9)), candidates: [] },
});

const says = (text: string): Provider => ({
  name: 'scripted',
  async *stream() {
    yield `REPAIRED: ${text}\n`;
  },
});

async function run(r: MediumRequest, provider: Provider, hybridRepair?: boolean) {
  const events: MediumEvent[] = [];
  await runMediumTurn(r, { provider, maxTokens: 100, timeoutMs: 5000, hybridRepair }, (e) => events.push(e));
  return events;
}
const repaired = (events: MediumEvent[]) => events.find((e) => e.event === 'repaired')?.data as { text: string; source: string };

describe('hybrid repair in the pipeline', () => {
  it('is off by default: the model text is used as before', async () => {
    expect(repaired(await run(req(), says(FIXED)))).toEqual({ text: FIXED, source: 'provider' });
  });

  it('takes a model word the decoder was unsure about', async () => {
    expect(repaired(await run(req([9, 20]), says(FIXED), true))).toEqual({ text: FIXED, source: 'provider' });
  });

  it('falls back to the rule text, labelled baseline, when the decoder gave no evidence', async () => {
    expect(repaired(await run(req(), says(FIXED), true))).toEqual({ text: RAW, source: 'baseline' });
  });

  it('still runs the repaired guardrail on the model text that the hybrid dropped', async () => {
    const events = await run(req([9, 20]), says('HELLO MY APPOINTMENT FIRE GA'), true);
    expect(events.find((e) => e.event === 'guardrail')?.data).toMatchObject({ kind: 'emergency', text: EMERGENCY_MESSAGE });
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { stop: true, reply: EMERGENCY_MESSAGE } });
  });

  it('still runs the raw guardrail before any model call', async () => {
    let called = false;
    const p: Provider = { name: 'spy', async *stream() { called = true; yield 'REPAIRED: X\n'; } };
    const r = req();
    r.turn = { raw: 'I NEED HELP NOW GA', confidence: [...'I NEED HELP NOW GA'].map(() => 0.9), candidates: [] };
    const events = await run(r, p, true);
    expect(called).toBe(false);
    expect(events.find((e) => e.event === 'guardrail')).toBeTruthy();
  });
});
