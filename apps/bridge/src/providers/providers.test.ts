import { describe, expect, it, vi } from 'vitest';
import type { MediumRequest } from '@ghostline/medium';
import { loadConfig } from '../config.ts';
import { mergeEnv } from '../envFile.ts';
import { configProblems, makeProvider } from './index.ts';
import type { ProviderItem } from './types.ts';

const req: MediumRequest = { mode: 'assistant', task: 'reply', history: [], turn: { raw: 'HI GA', confidence: [1, 1, 1, 1, 1], candidates: [] } };

/** A fetch double that returns an SSE body built from `events` and records the request. */
function fakeFetch(sse: string, status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init! });
    if (status !== 200) return new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status });
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        // Split into small chunks to exercise the stream parser.
        const bytes = new TextEncoder().encode(sse);
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  return { f: f as unknown as typeof fetch, calls };
}

const collect = async (it: AsyncIterable<ProviderItem>) => {
  let s = '';
  for await (const t of it) if (typeof t === 'string') s += t;
  return s;
};
const run = (p: ReturnType<typeof makeProvider>) =>
  collect(p.stream({ system: 'SYS', user: 'USER', request: req, maxTokens: 160, signal: new AbortController().signal }));

const OPENAI_SSE =
  'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n' +
  'data: {"choices":[{"delta":{"reasoning_content":"thinking..."}}]}\n\n' +
  'data: {"choices":[{"delta":{"content":"REPAIRED: HI\\nREPLY: HELLO"}}]}\n\n' +
  'data: {"choices":[{"delta":{"content":" THERE GA"}}]}\n\n' +
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
  'data: [DONE]\n\n';

const ANTHROPIC_SSE =
  'event: message_start\ndata: {"type":"message_start","message":{"content":[]}}\n\n' +
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n' +
  'event: ping\ndata: {"type": "ping"}\n\n' +
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"REPAIRED: HI\\nREPLY: HELLO"}}\n\n' +
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" THERE GA"}}\n\n' +
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n' +
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n' +
  'event: message_stop\ndata: {"type":"message_stop"}\n\n';

const cfg = (env: Record<string, string>) => loadConfig({ MEDIUM_ENABLED: 'true', ...env });

describe('decision 16: configurable AI providers', () => {
  it('reads the provider, model and the provider-specific key variable', () => {
    const c = cfg({ MEDIUM_PROVIDER: 'deepseek', MEDIUM_MODEL: 'm', DEEPSEEK_API_KEY: ' k ', OPENAI_API_KEY: 'other' });
    expect([c.provider, c.model, c.apiKey, c.baseUrl]).toEqual(['deepseek', 'm', 'k', 'https://api.deepseek.com']);
    expect(cfg({ MEDIUM_PROVIDER: 'gemini', MEDIUM_BASE_URL: 'https://proxy/v1' }).baseUrl).toBe('https://proxy/v1');
    expect(cfg({ MEDIUM_PROVIDER: 'bedrock', BEDROCK_MODEL_ID: 'b' }).model).toBe('b');
    expect(() => cfg({ MEDIUM_PROVIDER: 'skynet' })).toThrow(/not one of/);
  });

  it('names the missing variable and where to get it, never a value', () => {
    const p = configProblems(cfg({ MEDIUM_PROVIDER: 'anthropic' }));
    expect(p.join(' ')).toMatch(/ANTHROPIC_API_KEY is not set.*MEDIUM_MODEL is not set/);
    expect(configProblems(cfg({ MEDIUM_PROVIDER: 'mock' }))).toEqual([]);
  });

  for (const [id, url, keyHeader, tokensField] of [
    ['openai', 'https://api.openai.com/v1/chat/completions', 'authorization', 'max_completion_tokens'],
    ['deepseek', 'https://api.deepseek.com/chat/completions', 'authorization', 'max_tokens'],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'authorization', 'max_tokens'],
  ] as const) {
    it(`${id}: OpenAI-style streaming request and text deltas (reasoning ignored)`, async () => {
      const { f, calls } = fakeFetch(OPENAI_SSE);
      const keyEnv = { openai: 'OPENAI_API_KEY', deepseek: 'DEEPSEEK_API_KEY', gemini: 'GEMINI_API_KEY' }[id];
      const p = makeProvider(cfg({ MEDIUM_PROVIDER: id, MEDIUM_MODEL: 'model-x', [keyEnv]: 'secret-key' }), f);
      expect(await run(p)).toBe('REPAIRED: HI\nREPLY: HELLO THERE GA');
      expect(calls[0].url).toBe(url);
      const headers = calls[0].init.headers as Record<string, string>;
      expect(headers[keyHeader]).toBe('Bearer secret-key');
      const body = JSON.parse(String(calls[0].init.body));
      expect(body).toMatchObject({ model: 'model-x', stream: true, [tokensField]: 160 });
      expect(body.messages).toEqual([
        { role: 'system', content: 'SYS' },
        { role: 'user', content: 'USER' },
      ]);
      if (id === 'deepseek') expect(body.thinking).toEqual({ type: 'disabled' });
      if (id === 'gemini') expect(body.reasoning_effort).toBe('low');
    });
  }

  it('anthropic: Messages API request, text_delta events, ping ignored', async () => {
    const { f, calls } = fakeFetch(ANTHROPIC_SSE);
    const p = makeProvider(cfg({ MEDIUM_PROVIDER: 'anthropic', MEDIUM_MODEL: 'claude-x', ANTHROPIC_API_KEY: 'secret-key' }), f);
    expect(await run(p)).toBe('REPAIRED: HI\nREPLY: HELLO THERE GA');
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('secret-key');
    expect(headers['anthropic-version']).toBeTruthy();
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ model: 'claude-x', system: 'SYS', max_tokens: 160, stream: true, messages: [{ role: 'user', content: 'USER' }] });
  });

  it('HTTP errors become a short message without the key', async () => {
    const { f } = fakeFetch('', 401);
    const p = makeProvider(cfg({ MEDIUM_PROVIDER: 'openai', MEDIUM_MODEL: 'm', OPENAI_API_KEY: 'sk-supersecret' }), f);
    const err = await run(p).catch((e: Error) => e);
    expect(String(err)).toMatch(/OpenAI returned HTTP 401: invalid x-api-key/);
    expect(String(err)).not.toContain('supersecret');
  });
});

describe('apps/bridge/.env merge (setup tool)', () => {
  it('replaces set keys, keeps comments and other lines, quotes when needed', () => {
    const before = '# my settings\nPORT=9000\nMEDIUM_PROVIDER=mock\n';
    const after = mergeEnv(before, { MEDIUM_PROVIDER: 'anthropic', MEDIUM_MODEL: 'a b' });
    expect(after).toBe('# my settings\nPORT=9000\nMEDIUM_PROVIDER=anthropic\nMEDIUM_MODEL="a b"\n');
  });
});
