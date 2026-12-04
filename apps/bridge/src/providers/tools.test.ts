import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { checkProposal, postProcessReply, readBack, type Contact, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { loadConfig } from '../config.ts';
import { sendMessageTool } from '../errandTool.ts';
import { runMediumTurn } from '../pipeline.ts';
import { makeProvider } from './index.ts';
import type { ProviderItem } from './types.ts';

// Errands through native tool calling (LB-11.6, option B, task 17.5). Wire shapes follow each
// provider's streaming docs (read 2026-12-04); no provider has been called. The model replies in
// standin-errands.fixture.json come from a stand-in model (steering testing.md), not a provider.

const contacts: Contact[] = [{ name: 'ANNA', label: 'DAUGHTER' }];
const TOOL = sendMessageTool(contacts);

function fakeFetch(sse: string) {
  const bodies: Array<Record<string, unknown>> = [];
  const f = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init!.body)));
    const bytes = new TextEncoder().encode(sse);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 9) c.enqueue(bytes.slice(i, i + 9));
        c.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  return { f: f as unknown as typeof fetch, bodies };
}
const cfg = (id: string) =>
  loadConfig({ MEDIUM_ENABLED: 'true', MEDIUM_PROVIDER: id, MEDIUM_MODEL: 'model-x', OPENAI_API_KEY: 'k', DEEPSEEK_API_KEY: 'k', GEMINI_API_KEY: 'k', ANTHROPIC_API_KEY: 'k' });
const req: MediumRequest = { mode: 'assistant', task: 'reply', history: [], turn: { raw: 'HI GA', confidence: [1, 1, 1, 1, 1], candidates: [] }, contacts };
async function items(id: string, sse: string, tools = [TOOL]) {
  const { f, bodies } = fakeFetch(sse);
  const out: ProviderItem[] = [];
  for await (const x of makeProvider(cfg(id), f).stream({ system: 'SYS', user: 'USER', request: req, maxTokens: 160, signal: new AbortController().signal, tools })) out.push(x);
  return { out, body: bodies[0] };
}
const text = (xs: ProviderItem[]) => xs.filter((x): x is string => typeof x === 'string').join('');
const actions = (xs: ProviderItem[]) => xs.filter((x) => typeof x !== 'string');

// --- OpenAI-compatible (OpenAI, DeepSeek, Gemini) -------------------------------------------------
const oa = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const OPENAI_TOOL_SSE =
  oa({ choices: [{ index: 0, delta: { role: 'assistant', content: 'REPAIRED: TELL ANNA HI GA' } }] }) +
  oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'send_message', arguments: '' } }] } }] }) +
  oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"to": "AN' } }] } }] }) +
  oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: 'NA", "text": "HI"}' } }] } }] }) +
  oa({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }) +
  'data: [DONE]\n\n';

describe('OpenAI-compatible adapter: send_message tool', () => {
  for (const id of ['openai', 'deepseek', 'gemini']) {
    it(`${id}: sends the tool and turns streamed fragments into one action`, async () => {
      const { out, body } = await items(id, OPENAI_TOOL_SSE);
      expect(body.tools).toEqual([{ type: 'function', function: { name: 'send_message', description: TOOL.description, parameters: TOOL.parameters } }]);
      expect(body.tool_choice).toBe('auto');
      expect(text(out)).toBe('REPAIRED: TELL ANNA HI GA');
      expect(actions(out)).toEqual([{ action: { to: 'ANNA', text: 'HI' } }]);
    });
  }
  it('sends no tools when none are offered', async () => {
    const { body } = await items('openai', OPENAI_TOOL_SSE, []);
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
  });
  it('Gemini-style chunk: whole call at once, no index, arguments as an object', async () => {
    const sse = oa({ choices: [{ delta: { tool_calls: [{ id: 'x', type: 'function', function: { name: 'send_message', arguments: { to: 'ANNA', text: 'ON MY WAY' } } }] }, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n';
    expect(actions((await items('gemini', sse)).out)).toEqual([{ action: { to: 'ANNA', text: 'ON MY WAY' } }]);
  });
  it('arguments that do not parse give an invalid action; other tools are ignored', async () => {
    const bad = oa({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'send_message', arguments: '{"to": "ANNA", "te' } }] }, finish_reason: 'length' }] }) + 'data: [DONE]\n\n';
    expect(actions((await items('openai', bad)).out)).toEqual([{ action: { invalid: true } }]);
    const other = oa({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'get_weather', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n';
    expect(actions((await items('openai', other)).out)).toEqual([]);
  });
});

// --- Anthropic -----------------------------------------------------------------------------------
const an = (event: string, o: unknown) => `event: ${event}\ndata: ${JSON.stringify(o)}\n\n`;
const anthropicSse = (txt: string, call: { name: string; json: string[] } | null) =>
  an('message_start', { type: 'message_start', message: { content: [] } }) +
  an('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }) +
  an('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: txt } }) +
  an('content_block_stop', { type: 'content_block_stop', index: 0 }) +
  (call
    ? an('content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: call.name, input: {} } }) +
      call.json.map((p) => an('content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: p } })).join('') +
      an('content_block_stop', { type: 'content_block_stop', index: 1 })
    : '') +
  an('message_delta', { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn' } }) +
  an('message_stop', { type: 'message_stop' });

describe('Anthropic adapter: send_message tool', () => {
  it('sends the tool and yields text, then the action at content_block_stop', async () => {
    const { out, body } = await items('anthropic', anthropicSse('REPAIRED: TELL ANNA HI GA\n', { name: 'send_message', json: ['', '{"to":', ' "ANNA", "te', 'xt": "HI"}'] }));
    expect(body.tools).toEqual([{ name: 'send_message', description: TOOL.description, input_schema: TOOL.parameters }]);
    expect(body.tool_choice).toEqual({ type: 'auto' });
    expect(out).toEqual(['REPAIRED: TELL ANNA HI GA\n', { action: { to: 'ANNA', text: 'HI' } }]);
  });
  it('bad partial JSON gives an invalid action; another tool is ignored; no tools, no fields', async () => {
    expect(actions((await items('anthropic', anthropicSse('X', { name: 'send_message', json: ['{"to": "AN'] }))).out)).toEqual([{ action: { invalid: true } }]);
    expect(actions((await items('anthropic', anthropicSse('X', { name: 'other', json: ['{}'] }))).out)).toEqual([]);
    const { body } = await items('anthropic', anthropicSse('X', null), []);
    expect(body.tools).toBeUndefined();
  });
});

// --- Stand-in model replies through each wire format and the whole pipeline ---------------------
interface StandIn {
  source: string;
  cases: Array<{ id: string; raw: string; text: string; tool_call: { name: string; arguments: Record<string, unknown> } | null }>;
}
const fixture = JSON.parse(readFileSync(new URL('./standin-errands.fixture.json', import.meta.url), 'utf8')) as StandIn;

/** Split text into small deltas, as a provider would stream it. */
const pieces = (s: string, n = 5) => Array.from({ length: Math.ceil(s.length / n) }, (_, i) => s.slice(i * n, i * n + n));
function openaiStream(c: StandIn['cases'][number]): string {
  let s = pieces(c.text).map((t) => oa({ choices: [{ index: 0, delta: { content: t } }] })).join('');
  if (c.tool_call) {
    const args = JSON.stringify(c.tool_call.arguments);
    s += oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: c.tool_call.name, arguments: '' } }] } }] });
    s += pieces(args, 7).map((a) => oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: a } }] } }] })).join('');
  }
  return s + oa({ choices: [{ index: 0, delta: {}, finish_reason: c.tool_call ? 'tool_calls' : 'stop' }] }) + 'data: [DONE]\n\n';
}
const anthropicStream = (c: StandIn['cases'][number]) => anthropicSse(c.text, c.tool_call ? { name: c.tool_call.name, json: pieces(JSON.stringify(c.tool_call.arguments), 7) } : null);

describe('stand-in model replies (not a provider run)', () => {
  it('the fixture says where it came from', () => {
    expect(fixture.source).toMatch(/^stand-in model: Kiro sub-agent/);
    expect(fixture.source).toMatch(/not a provider call/);
    expect(fixture.cases.map((c) => c.id)).toEqual(['demo', 'label', 'unknown', 'ordinary', 'garbled', 'mention']);
  });
  for (const [wire, build, id] of [
    ['OpenAI-compatible', openaiStream, 'deepseek'],
    ['Anthropic', anthropicStream, 'anthropic'],
  ] as const) {
    for (const c of fixture.cases) {
      it(`${wire}: ${c.id}`, async () => {
        const { f, bodies } = fakeFetch(build(c));
        const events: MediumEvent[] = [];
        const r: MediumRequest = { mode: 'assistant', task: 'reply', history: [], turn: { raw: c.raw, confidence: [...c.raw].map(() => 0.9), candidates: [] }, contacts };
        await runMediumTurn(r, { provider: makeProvider(cfg(id), f), maxTokens: 160, timeoutMs: 5000 }, (e) => events.push(e));
        // The bridge offered the tool and the errands prompt.
        expect(JSON.stringify(bodies[0])).toContain('send_message');
        expect(JSON.stringify(bodies[0])).toContain('Errands. You can send a short message');
        const done = events.at(-1);
        if (done?.event !== 'done') throw new Error('no done');
        expect(done.data.promptVersion).toBe('v1+errands');
        if (c.tool_call) {
          const p = checkProposal(c.tool_call.arguments.to, c.tool_call.arguments.text, contacts);
          if (!p.ok) throw new Error(`stand-in proposal rejected: ${p.reason}`);
          expect(events.map((e) => e.event)).toEqual(['repaired', 'errand', 'done']);
          expect(events[1]).toEqual({ event: 'errand', data: { to: p.to, text: p.text } });
          expect(done.data.reply).toBe(readBack(p.to, p.text));
        } else {
          expect(events.map((e) => e.event)).not.toContain('errand');
          expect(done.data.reply).toBe(postProcessReply(c.text.split('\n').slice(1).join(' ')));
        }
      });
    }
  }
  it('no contacts: no tool and no errands prompt are sent', async () => {
    const { f, bodies } = fakeFetch(openaiStream(fixture.cases[0]));
    const r: MediumRequest = { ...req, contacts: undefined };
    await runMediumTurn(r, { provider: makeProvider(cfg('openai'), f), maxTokens: 160, timeoutMs: 5000 }, () => {});
    expect(bodies[0].tools).toBeUndefined();
    expect(JSON.stringify(bodies[0])).not.toContain('Errands.');
  });
});

describe('which providers propose errands', () => {
  it('tools for OpenAI, DeepSeek, Gemini and Anthropic; rules for the mock; none for Bedrock', () => {
    for (const id of ['openai', 'deepseek', 'gemini', 'anthropic']) expect(makeProvider(cfg(id)).errands, id).toBe('tools');
    expect(makeProvider(loadConfig({ MEDIUM_ENABLED: 'true' })).errands).toBe('rules');
    expect(makeProvider(loadConfig({ MEDIUM_ENABLED: 'true', MEDIUM_PROVIDER: 'bedrock', BEDROCK_MODEL_ID: 'b' })).errands).toBeUndefined();
  });
});
