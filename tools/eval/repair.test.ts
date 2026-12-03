import { describe, expect, it } from 'vitest';
import { baselineRepair } from '../../packages/medium/src/index.ts';
import { FIGS, textToCodes } from '../../packages/modem/src/index.ts';
import type { RxChar } from '../../packages/medium/src/index.ts';
import { unquote, type PipelineDeps } from '../../apps/bridge/src/pipeline.ts';
import type { Provider, ProviderRequest } from '../../apps/bridge/src/providers/types.ts';
import { SYNTHETIC_CONFIDENCE, buildRepairSet, receiveChars } from './repair-set.ts';
import { evaluate, evaluateHybrid, evaluateProvider } from './repair.ts';
import type { RepairCase } from './repair-set.ts';

describe('LB-3 repair eval (baseline)', () => {
  it('the garbled set is deterministic and covers all four kinds', () => {
    const a = buildRepairSet();
    expect(buildRepairSet()).toEqual(a);
    expect(new Set(a.map((c) => c.kind))).toEqual(new Set(['lost-shift', 'drop', 'bitflip', 'no-unshift-sender']));
  });

  it('baseline stays at or above its measured level (regression floor, not the 80% LLM target)', async () => {
    const r = await evaluate('baseline', (c) => baselineRepair(c.garbled));
    expect(r.exactRate).toBeGreaterThanOrEqual(0.66);
    expect(r.cerAfter).toBeLessThan(r.cerBefore);
    expect(r.byKind['lost-shift'].exact).toBe(r.byKind['lost-shift'].cases);
    expect(r.byKind['no-unshift-sender'].exact).toBe(r.byKind['no-unshift-sender'].cases);
  });

  it('held-out corruptions (seed 7) stay at or above their measured level', async () => {
    const r = await evaluate('baseline', (c) => baselineRepair(c.garbled), buildRepairSet(7));
    expect(r.exactRate).toBeGreaterThanOrEqual(0.55);
  });
});

describe('LB-3 provider attribution', () => {
  const cases: RepairCase[] = [{ clean: 'HELLO GA', garbled: 'HELLO GA', kind: 'drop' }];

  it.each([
    { label: 'labelled repair', chunks: ['REPAIRED: HELLO GA\n'], fail: false, expected: 'provider' },
    { label: 'missing label', chunks: ['HELLO GA'], fail: false, expected: 'fallback' },
    { label: 'empty repair', chunks: ['REPAIRED: \n'], fail: false, expected: 'fallback' },
    { label: 'provider failure', chunks: [], fail: true, expected: 'error' },
    { label: 'failure after a repair', chunks: ['REPAIRED: HELLO GA\n'], fail: true, expected: 'error' },
  ] as const)('$label', async ({ chunks, fail, expected }) => {
    const provider = {
      name: 'fixture',
      async *stream() {
        yield* chunks;
        if (fail) throw new Error('test failure');
      },
    };
    const run = await evaluateProvider({ provider, maxTokens: 160, timeoutMs: 1000 }, provider.name, cases);
    expect(run.cases).toBe(1);
    expect(run.outcomes).toEqual({ provider: 0, fallback: 0, error: 0, [expected]: 1 });
    expect(run.exact).toBe(expected === 'provider' ? 1 : 0);
  });
});

describe('LB-3 provider input matches the browser', () => {
  /** Provider that records every request and answers with a fixed repair. */
  function capture() {
    const requests: ProviderRequest[] = [];
    const provider: Provider = {
      name: 'capture',
      async *stream(req) {
        requests.push(req);
        yield 'REPAIRED: X\n';
      },
    };
    const deps: PipelineDeps = { provider, maxTokens: 160, timeoutMs: 1000 };
    return { requests, deps };
  }

  // Corruption step: the real codes of the sentence, optionally with the first FIGS lost.
  const SENTINEL = 'SENTINEL CLEAN TEXT';
  const losingFigs = (text: string) => {
    const codes = textToCodes(text);
    codes.splice(codes.indexOf(FIGS), 1);
    return receiveChars(codes);
  };
  const fromChars = (chars: RxChar[]): RepairCase => ({ clean: SENTINEL, garbled: chars.map((c) => c.ch).join(''), kind: 'lost-shift', chars });

  it('sends the alternate-shift candidate for a lost FIGS, built from the received characters', async () => {
    const { requests, deps } = capture();
    const c = fromChars(losingFigs('CALL 555-1234 GA'));
    await evaluateProvider(deps, 'capture', [c]);
    const turn = requests[0].request.turn;
    expect(turn.raw).toBe(c.garbled);
    expect(turn.raw).toBe('CALL TTTAQWER GA');
    const hit = turn.candidates.find((k) => k.alt === '555-1234');
    expect(hit).toBeDefined();
    expect(turn.raw.slice(hit!.start, hit!.end)).toBe('TTTAQWER');
    expect(turn.confidence).toEqual([...c.garbled].map(() => SYNTHETIC_CONFIDENCE)); // synthetic, not measured
    expect(JSON.stringify(turn)).not.toContain('SENTINEL'); // the clean text is never used to build the input
  });

  it.each(['CALL 555-1234 GA', 'SEE YOU AT 10:30 GA'])('negative control: undamaged "%s" has no candidates and the raw text is untouched', async (text) => {
    const { requests, deps } = capture();
    const c = fromChars(receiveChars(textToCodes(text)));
    await evaluateProvider(deps, 'capture', [c]);
    const turn = requests[0].request.turn;
    expect(turn.raw).toBe(text);
    expect(turn.candidates).toEqual([]);
    expect(JSON.stringify(turn)).not.toContain('SENTINEL');
  });

  it('a case without code metadata falls back to the text-only proxy (synthetic confidence, raw untouched)', async () => {
    const { requests, deps } = capture();
    await evaluateProvider(deps, 'capture', [{ clean: SENTINEL, garbled: 'CALL TTTAQWER GA', kind: 'lost-shift' }]);
    const turn = requests[0].request.turn;
    expect(turn.raw).toBe('CALL TTTAQWER GA');
    expect(turn.confidence).toEqual([...turn.raw].map(() => SYNTHETIC_CONFIDENCE));
    expect(JSON.stringify(turn)).not.toContain('SENTINEL');
  });

  it('every generated case carries metadata that matches its garbled text', () => {
    for (const c of buildRepairSet()) expect(c.chars?.map((x) => x.ch).join('')).toBe(c.garbled);
  });
});

describe('LB-3 model output cleanup', () => {
  const run = (said: string, garbled: string, clean: string) => {
    const provider: Provider = {
      name: 'quoted',
      async *stream() {
        yield `REPAIRED: ${said}\n`;
      },
    };
    return evaluateProvider({ provider, maxTokens: 160, timeoutMs: 1000 }, 'quoted', [{ clean, garbled, kind: 'drop' }]);
  };

  it.each([
    ['"MY NUMBER IS 555-0142 GA"', 'MY NUMBER IS 555-0142 GA'],
    ['MY NUMBER IS 555-0142 GA', 'MY NUMBER IS 555-0142 GA'],
    ['THE "BIG" DOOR GA', 'THE "BIG" DOOR GA'],
    ['"A" AND "B" GA', '"A" AND "B" GA'], // outer and interior quotes together: left alone
  ])('wrapping quotes: %s', async (said, expected) => {
    expect((await run(said, 'X', expected)).exact).toBe(1);
  });

  it('keeps matching quotes the caller already had in the raw text', async () => {
    expect((await run('"HELLO GA"', '"HELLO GA"', '"HELLO GA"')).exact).toBe(1);
  });

  it('unquote only strips when the raw text is not itself wrapped', () => {
    expect(unquote('"HELLO GA"')).toBe('HELLO GA');
    expect(unquote('"HELLO GA"', 'HELO GA')).toBe('HELLO GA');
    expect(unquote('"HELLO GA"', ' "HELLO GA" ')).toBe('"HELLO GA"');
    expect(unquote('THE "BIG" DOOR', 'X')).toBe('THE "BIG" DOOR');
  });
});

describe('hybrid repair scoring', () => {
  // Two letters swapped (two edits): the rules leave it. On the figures page it is not number-like, so the decoder input has no candidate for it.
  const clean = 'HELLO MY BIRTHDAY GA';
  const garbled = 'HELLO MY BIRTHDYA GA';
  const withConfidence = (low: boolean): RepairCase => ({
    clean,
    garbled,
    kind: 'bitflip',
    chars: [...garbled].map((ch, i) => ({ ch, code: 1, shift: 'LTRS' as const, confidence: low && i >= 9 && i < 17 ? 0.2 : SYNTHETIC_CONFIDENCE })),
  });
  const provider = (text: string): Provider => ({
    name: 'fixture',
    async *stream() {
      yield `REPAIRED: ${text}\n`;
    },
  });

  it.each([
    { label: 'decoder unsure', low: true, exact: 1 },
    { label: 'no evidence', low: false, exact: 0 },
  ])('scores the same model outputs separately from the pure model ($label)', async ({ low, exact }) => {
    const cases = [withConfidence(low)];
    const modelTexts: string[] = [];
    const pure = await evaluateProvider({ provider: provider(clean), maxTokens: 160, timeoutMs: 1000 }, 'pure', cases, modelTexts);
    expect(modelTexts).toEqual([clean]);
    expect(pure.exact).toBe(1); // the pure model score does not depend on the hybrid
    const hybrid = await evaluateHybrid(modelTexts, 'hybrid', cases);
    expect(hybrid.exact).toBe(exact);
    expect(hybrid.hybrid).toEqual(low ? { accepted: 1, rejected: 0 } : { accepted: 0, rejected: 1 });
  });

  it('does not let the model damage text the rules got right', async () => {
    const cases: RepairCase[] = [{ clean: 'MY NUMBER IS 4417 GA', garbled: 'MY NUMBER IS 4417 GA', kind: 'drop' }];
    const modelTexts = ['MY NUMBER IS 4471 GA'];
    const hybrid = await evaluateHybrid(modelTexts, 'hybrid', cases);
    expect(hybrid.exact).toBe(1);
  });

  it('requires one model text per case', async () => {
    await expect(evaluateHybrid([], 'hybrid', [withConfidence(true)])).rejects.toThrow();
  });
});
