import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bookingReadBack, checkBooking, postProcessReply, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { bookAppointmentTool } from '../bookingTool.ts';
import { loadConfig } from '../config.ts';
import { runMediumTurn } from '../pipeline.ts';
import { buildPrompt } from '../prompts.ts';
import { makeProvider } from './index.ts';
import type { Provider, ProviderItem } from './types.ts';

// Booking through native tool calling (LB-12.8, task 18.5). Wire shapes follow each provider's
// streaming docs, as in tools.test.ts; no provider has been called. The model replies in
// standin-booking.fixture.json come from a stand-in model (decision 24), not a provider.

interface StandIn {
  source: string;
  profile: string;
  calendar: { today: 'FRI'; open: string[] };
  tool: ReturnType<typeof bookAppointmentTool>;
  cases: Array<{
    id: string;
    raw: string;
    history: MediumRequest['history'];
    candidates?: MediumRequest['turn']['candidates'];
    text: string;
    tool_call: { name: string; arguments: Record<string, unknown> } | null;
  }>;
}
const fixture = JSON.parse(readFileSync(new URL('./standin-booking.fixture.json', import.meta.url), 'utf8')) as StandIn;
const calendar = fixture.calendar;
const TOOL = bookAppointmentTool(calendar.open);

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
const turn = (raw: string, candidates: MediumRequest['turn']['candidates'] = []) => ({ raw, confidence: [...raw].map(() => 0.9), candidates });
const attendant = (raw: string, extra: Partial<MediumRequest> = {}): MediumRequest => ({ mode: 'attendant', task: 'reply', history: [], turn: turn(raw), orgProfile: fixture.profile, calendar, ...extra });
async function items(id: string, sse: string, tools = [TOOL]) {
  const { f } = fakeFetch(sse);
  const out: ProviderItem[] = [];
  for await (const x of makeProvider(cfg(id), f).stream({ system: 'SYS', user: 'USER', request: attendant('HI GA'), maxTokens: 160, signal: new AbortController().signal, tools })) out.push(x);
  return out;
}
const nonText = (xs: ProviderItem[]) => xs.filter((x) => typeof x !== 'string');
const pieces = (s: string, n = 5) => Array.from({ length: Math.ceil(s.length / n) }, (_, i) => s.slice(i * n, i * n + n));

// --- OpenAI-compatible (OpenAI, DeepSeek, Gemini) -------------------------------------------------
const oa = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
function openaiStream(text: string, call: { name: string; arguments: unknown } | null): string {
  let s = pieces(text).map((t) => oa({ choices: [{ index: 0, delta: { content: t } }] })).join('');
  if (call) {
    s += oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: call.name, arguments: '' } }] } }] });
    s += pieces(JSON.stringify(call.arguments), 7).map((a) => oa({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: a } }] } }] })).join('');
  }
  return s + oa({ choices: [{ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }] }) + 'data: [DONE]\n\n';
}
// --- Anthropic -----------------------------------------------------------------------------------
const an = (event: string, o: unknown) => `event: ${event}\ndata: ${JSON.stringify(o)}\n\n`;
const anthropicStream = (txt: string, call: { name: string; arguments: unknown } | null, json?: string[]) =>
  an('message_start', { type: 'message_start', message: { content: [] } }) +
  an('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }) +
  an('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: txt } }) +
  an('content_block_stop', { type: 'content_block_stop', index: 0 }) +
  (call
    ? an('content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: call.name, input: {} } }) +
      (json ?? pieces(JSON.stringify(call.arguments), 7)).map((p) => an('content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: p } })).join('') +
      an('content_block_stop', { type: 'content_block_stop', index: 1 })
    : '') +
  an('message_delta', { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn' } }) +
  an('message_stop', { type: 'message_stop' });

const BOOK = { name: 'book_appointment', arguments: { slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' } };

describe('adapters: book_appointment tool', () => {
  for (const id of ['openai', 'deepseek', 'gemini']) {
    it(`${id}: streamed fragments become one booking item`, async () => {
      expect(nonText(await items(id, openaiStream('REPAIRED: MON 9AM GA', BOOK)))).toEqual([{ booking: { slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' } }]);
    });
  }
  it('Gemini-style chunk: whole call at once, no index, arguments as an object', async () => {
    const sse = oa({ choices: [{ delta: { tool_calls: [{ id: 'x', type: 'function', function: { name: 'book_appointment', arguments: BOOK.arguments } }] }, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n';
    expect(nonText(await items('gemini', sse))).toEqual([{ booking: BOOK.arguments }]);
  });
  it('arguments that do not parse give an invalid booking', async () => {
    const bad = oa({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'book_appointment', arguments: '{"slot": "MON 9AM", "na' } }] }, finish_reason: 'length' }] }) + 'data: [DONE]\n\n';
    expect(nonText(await items('openai', bad))).toEqual([{ booking: { invalid: true } }]);
    expect(nonText(await items('anthropic', anthropicStream('X', BOOK, ['{"slot": "MO'])))).toEqual([{ booking: { invalid: true } }]);
  });
  it('Anthropic: text, then the booking at content_block_stop', async () => {
    expect(await items('anthropic', anthropicStream('REPAIRED: MON 9AM GA\n', BOOK))).toEqual(['REPAIRED: MON 9AM GA\n', { booking: BOOK.arguments }]);
  });
  it('send_message still yields an errand action', async () => {
    expect(nonText(await items('openai', openaiStream('', { name: 'send_message', arguments: { to: 'ANNA', text: 'HI' } })))).toEqual([{ action: { to: 'ANNA', text: 'HI' } }]);
  });
});

describe('the bridge offers book_appointment only in Auto-attendant mode with a calendar', () => {
  const body = async (r: MediumRequest, id = 'openai') => {
    const { f, bodies } = fakeFetch(openaiStream('REPAIRED: HI\nREPLY: HELLO GA', null));
    const events: MediumEvent[] = [];
    await runMediumTurn(r, { provider: makeProvider(cfg(id), f), maxTokens: 160, timeoutMs: 5000 }, (e) => events.push(e));
    return { b: bodies[0], events };
  };
  it('attendant with a calendar: the tool with the open slots as its enum, the booking prompt, v1+booking', async () => {
    const { b, events } = await body(attendant('HI GA'));
    expect(b.tools).toEqual([{ type: 'function', function: { name: 'book_appointment', description: TOOL.description, parameters: TOOL.parameters } }]);
    expect(JSON.stringify(b)).toContain('Booking. You can book an appointment');
    expect(JSON.stringify(b)).toContain('Today is FRI. Appointment days: MON TUE WED.');
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { promptVersion: 'v1+booking' } });
  });
  it('Anthropic gets the same tool in its own shape', async () => {
    const { f, bodies } = fakeFetch(anthropicStream('REPAIRED: HI\nREPLY: HELLO GA', null));
    await runMediumTurn(attendant('HI GA'), { provider: makeProvider(cfg('anthropic'), f), maxTokens: 160, timeoutMs: 5000 }, () => {});
    expect(bodies[0].tools).toEqual([{ name: 'book_appointment', description: TOOL.description, input_schema: TOOL.parameters }]);
  });
  it('no calendar, another mode, or no open slots: no tool; the prompt files are unchanged otherwise', async () => {
    const none = await body(attendant('HI GA', { calendar: undefined }));
    expect(none.b.tools).toBeUndefined();
    expect(JSON.stringify(none.b)).not.toContain('Booking.');
    expect(none.events.at(-1)).toMatchObject({ data: { promptVersion: 'v1' } });
    const assistant = await body({ ...attendant('HI GA'), mode: 'assistant', calendar: undefined });
    expect(assistant.b.tools).toBeUndefined();
    const empty = await body(attendant('HI GA', { calendar: { today: 'FRI', open: [] } }));
    expect(empty.b.tools).toBeUndefined();
    expect(JSON.stringify(empty.b)).toContain('Open slots:\\n(none)');
    // Without the booking option, the prompt is what it was before LB-12.
    const r = attendant('HI GA');
    expect(buildPrompt(r).system).toBe(buildPrompt({ ...r, calendar: undefined }).system);
    expect(buildPrompt(r, { booking: true }).system.startsWith(buildPrompt(r).system)).toBe(true);
  });
});

describe('hold-back gate for booking (reading (g))', () => {
  function scripted(itemsList: ProviderItem[]) {
    const state = { finished: false };
    const provider: Provider = {
      name: 'scripted',
      booking: 'tools',
      async *stream() {
        for (const it of itemsList) yield it;
        state.finished = true;
      },
    };
    return { provider, state };
  }
  const run = async (r: MediumRequest, p: ReturnType<typeof scripted>) => {
    const events: MediumEvent[] = [];
    const at: boolean[] = [];
    await runMediumTurn(r, { provider: p.provider, maxTokens: 100, timeoutMs: 5000 }, (e) => (events.push(e), e.event === 'token' && at.push(p.state.finished)));
    return { events, at };
  };
  it('drops reply text written before the booking call', async () => {
    const { events } = await run(attendant('MON 9AM. MY NAME IS SAM LEE, FOR A COUGH GA'), scripted(['REPAIRED: MON 9AM\n', 'REPLY: OK LET ME ', 'BOOK THAT GA', { booking: BOOK.arguments }]));
    expect(events.map((e) => e.event)).toEqual(['repaired', 'booking', 'done']);
  });
  it('holds every later turn once booking came up in the call, and sends the held text at the end', async () => {
    const history: MediumRequest['history'] = [{ who: 'tty', text: 'I NEED AN APPOINTMENT GA' }];
    const { events, at } = await run(attendant('SAM LEE GA', { history }), scripted(['REPAIRED: SAM LEE\n', 'REPLY: THANKS SAM. ', 'WHAT IS THE VISIT FOR GA']));
    expect(at.length).toBeGreaterThan(0);
    expect(at.every(Boolean)).toBe(true);
    expect(events.at(-1)).toMatchObject({ data: { reply: 'THANKS SAM. WHAT IS THE VISIT FOR GA' } });
  });
  it('a turn with no booking talk streams as before', async () => {
    const { at } = await run(attendant('HELLO GA'), scripted(['REPAIRED: HELLO\n', 'REPLY: HELLO. HOW CAN ', 'I HELP GA']));
    expect(at.some((f) => !f)).toBe(true);
  });
  it('a send_message call in Auto-attendant mode is ignored', async () => {
    const { events } = await run(attendant('TELL ANNA HI GA'), scripted(['REPAIRED: TELL ANNA HI\n', { action: { to: 'ANNA', text: 'HI' } }, 'REPLY: I CAN TAKE A MESSAGE GA']));
    expect(events.map((e) => e.event)).not.toContain('errand');
    expect(events.at(-1)).toMatchObject({ data: { reply: 'I CAN TAKE A MESSAGE GA' } });
  });
});

describe('stand-in model replies (not a provider run)', () => {
  it('the fixture says where it came from', () => {
    expect(fixture.source).toMatch(/^stand-in model: Kiro sub-agent/);
    expect(fixture.source).toMatch(/not a provider call/);
    expect(fixture.tool).toEqual(TOOL);
    expect(fixture.cases.map((c) => c.id)).toEqual(['offer', 'book', 'ask', 'not-open', 'ordinary', 'garbled']);
  });
  for (const [wire, id] of [
    ['OpenAI-compatible', 'deepseek'],
    ['Anthropic', 'anthropic'],
  ] as const) {
    for (const c of fixture.cases) {
      it(`${wire}: ${c.id}`, async () => {
        const sse = id === 'anthropic' ? anthropicStream(c.text, c.tool_call) : openaiStream(c.text, c.tool_call);
        const { f, bodies } = fakeFetch(sse);
        const events: MediumEvent[] = [];
        const r = attendant(c.raw, { history: c.history, turn: turn(c.raw, c.candidates) });
        await runMediumTurn(r, { provider: makeProvider(cfg(id), f), maxTokens: 160, timeoutMs: 5000 }, (e) => events.push(e));
        // The bridge sent exactly the prompt the stand-in saw.
        const sent = JSON.stringify(bodies[0]);
        const { system, user } = buildPrompt(r, { booking: true });
        expect(sent).toContain(JSON.stringify(system).slice(1, -1));
        expect(sent).toContain(JSON.stringify(user).slice(1, -1));
        const done = events.at(-1);
        if (done?.event !== 'done') throw new Error('no done');
        expect(done.data.promptVersion).toBe('v1+booking');
        if (c.tool_call) {
          const a = c.tool_call.arguments;
          const p = checkBooking(a.slot, a.name, a.reason, calendar.open);
          if (!p.ok) throw new Error(`stand-in booking rejected: ${p.problem}`);
          expect(events.map((e) => e.event)).toEqual(['repaired', 'booking', 'done']);
          expect(events[1]).toEqual({ event: 'booking', data: { slot: p.slot, name: p.name, reason: p.reason } });
          expect(done.data.reply).toBe(bookingReadBack(p.slot, p.name, p.reason));
        } else {
          expect(events.map((e) => e.event)).not.toContain('booking');
          expect(done.data.reply).toBe(postProcessReply(c.text.split('\n').slice(1).join(' ')));
        }
      });
    }
  }
});

describe('which providers propose bookings', () => {
  it('tools for OpenAI, DeepSeek, Gemini and Anthropic; rules for the mock; none for Bedrock', () => {
    for (const id of ['openai', 'deepseek', 'gemini', 'anthropic']) expect(makeProvider(cfg(id)).booking, id).toBe('tools');
    expect(makeProvider(loadConfig({ MEDIUM_ENABLED: 'true' })).booking).toBe('rules');
    expect(makeProvider(loadConfig({ MEDIUM_ENABLED: 'true', MEDIUM_PROVIDER: 'bedrock', BEDROCK_MODEL_ID: 'b' })).booking).toBeUndefined();
  });
});
