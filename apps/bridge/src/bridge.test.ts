import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRISIS_MESSAGE, EMERGENCY_MESSAGE, SseParser, TTY_CHARSET_CHECK, type MediumEvent } from './testUtil.ts';
import { loadConfig } from './config.ts';
import { MockProvider } from './providers/mock.ts';
import { clientIp, createBridge, type LogFn } from './server.ts';
import { RateLimiter } from './rateLimit.ts';
import type { Provider } from './providers/types.ts';

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

async function start(env: Record<string, string>, provider: Provider = new MockProvider({ ttftMs: 0, tokenMs: 0 }), log: LogFn = () => {}) {
  const config = loadConfig({ MEDIUM_ENABLED: 'true', ...env });
  server = createBridge({ config, provider, log });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const turn = (raw: string) => ({ raw, confidence: [...raw].map(() => 0.9), candidates: [] });
const body = (raw: string, extra: object = {}) => ({ mode: 'assistant', task: 'reply', history: [], turn: turn(raw), ...extra });

async function post(base: string, b: unknown) {
  const res = await fetch(base + '/api/medium', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  if (!res.headers.get('content-type')?.includes('event-stream')) return { status: res.status, events: [] as MediumEvent[], json: await res.json() };
  const p = new SseParser();
  return { status: res.status, events: p.push(await res.text()), json: null };
}

describe('bridge', () => {
  it('reports a custom inference endpoint without exposing its address', async () => {
    const provider = { name: 'openai', stream: async function* () {} };
    const base = await start({ MEDIUM_PROVIDER: 'openai', MEDIUM_BASE_URL: 'http://localhost:9988/v1' }, provider);
    expect(await (await fetch(base + '/api/health')).json()).toEqual({ enabled: true, provider: 'openai', customEndpoint: true });
  });
  it('LB-5: kill switch refuses with 503 and never calls the provider', async () => {
    const spy: Provider = { name: 'spy', stream: vi.fn() as unknown as Provider['stream'] };
    const base = await start({ MEDIUM_ENABLED: 'false' }, spy);
    const r = await post(base, body('HELLO GA'));
    expect(r.status).toBe(503);
    expect(spy.stream).not.toHaveBeenCalled();
    expect(await (await fetch(base + '/api/health')).json()).toEqual({ enabled: false, provider: null });
  });

  it('kill switch is off unless MEDIUM_ENABLED is exactly "true"', () => {
    expect(loadConfig({}).enabled).toBe(false);
    expect(loadConfig({ MEDIUM_ENABLED: '1' }).enabled).toBe(false);
    expect(loadConfig({ MEDIUM_ENABLED: 'true' }).enabled).toBe(true);
  });

  it('streams repaired, tokens and done in order; the reply is a valid TTY turn', async () => {
    const base = await start({});
    const r = await post(base, body('HELLO CAN YOU HELP WITH MY BILL GA'));
    expect(r.status).toBe(200);
    const kinds = r.events.map((e) => e.event);
    expect(kinds[0]).toBe('repaired');
    expect(kinds[kinds.length - 1]).toBe('done');
    expect(kinds.filter((k) => k === 'token').length).toBeGreaterThan(1);
    const done = r.events.at(-1)!;
    if (done.event !== 'done') throw new Error();
    const tokens = r.events.filter((e) => e.event === 'token').map((e) => (e.event === 'token' ? e.data.text : '')).join('');
    expect(tokens).toBe(done.data.reply);
    TTY_CHARSET_CHECK(done.data.reply);
  });

  it('LB-4.3: emergency text short-circuits on the bridge, the model is never asked', async () => {
    const spy: Provider = { name: 'spy', stream: vi.fn() as unknown as Provider['stream'] };
    const base = await start({}, spy);
    const r = await post(base, body('PLEASE SEND AN AMBULENCE GA'));
    expect(spy.stream).not.toHaveBeenCalled();
    expect(r.events.map((e) => e.event)).toEqual(['repaired', 'guardrail', 'done']);
    expect(r.events[2]).toMatchObject({ data: { reply: EMERGENCY_MESSAGE, stop: true } });
  });

  it('LB-9: self-harm text returns crisis resources without the model', async () => {
    const spy: Provider = { name: 'spy', stream: vi.fn() as unknown as Provider['stream'] };
    const base = await start({}, spy);
    const r = await post(base, body('I WANT TO DIE GA'));
    expect(spy.stream).not.toHaveBeenCalled();
    expect(r.events[2]).toMatchObject({ data: { reply: CRISIS_MESSAGE, stop: false } });
  });

  it('emergency revealed only by the model repair still stops the reply', async () => {
    const model: Provider = {
      name: 'fake',
      async *stream() {
        yield 'REPAIRED: MY HUSBAND HAS CHEST PAIN\nREPLY: OK GA';
      },
    };
    const base = await start({}, model);
    const r = await post(base, body('MY HUSBAND HAS CH?ST P4IN'));
    expect(r.events.some((e) => e.event === 'token')).toBe(false);
    expect(r.events.at(-1)).toMatchObject({ data: { reply: EMERGENCY_MESSAGE, stop: true } });
  });

  it('LB-1.2: an over-long, lowercase, emoji reply from the model is shaped on the bridge', async () => {
    const model: Provider = {
      name: 'fake',
      async *stream() {
        yield 'REPAIRED: hi\nREPLY: ';
        for (let i = 0; i < 80; i++) yield `word${i} 😀 `;
      },
    };
    const base = await start({}, model);
    const r = await post(base, body('HI GA'));
    const done = r.events.at(-1)!;
    if (done.event !== 'done') throw new Error();
    TTY_CHARSET_CHECK(done.data.reply);
  });

  it('LB-10.1: validation, size cap and rate limit', async () => {
    const base = await start({ MEDIUM_RATE_PER_MIN: '1', MEDIUM_BURST: '3' });
    expect((await post(base, { mode: 'nope' })).status).toBe(400);
    const big = await fetch(base + '/api/medium', { method: 'POST', body: 'x'.repeat(20_000) }).catch(() => null);
    expect(big === null || big.status === 413).toBe(true);
    // Every request takes a token, valid or not: burst of 3 is now used up or nearly so.
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await post(base, body('HI GA'))).status);
    expect(statuses).toContain(429);
  });

  it('LB-6.3: logs carry no conversation text', async () => {
    const lines: string[] = [];
    const base = await start({}, undefined, (e) => lines.push(JSON.stringify(e)));
    await post(base, body('SECRET WORDS ABOUT MY BILL GA'));
    await post(base, body('I WANT TO DIE GA'));
    expect(lines.length).toBe(2);
    for (const l of lines) {
      expect(l).not.toMatch(/SECRET|BILL|DIE|127\.0\.0\.1/);
    }
  });

  it('LB-10.8: CORS preflight and SSE POST from an allowed origin; other origins refused', async () => {
    const web = 'https://ghostline.example.app';
    const base = await start({ ALLOWED_ORIGIN: `${web}, https://preview.example.app` });
    const pre = await fetch(base + '/api/medium', {
      method: 'OPTIONS',
      headers: { origin: web, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(web);
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST');
    expect(pre.headers.get('access-control-allow-headers')).toContain('content-type');

    const res = await fetch(base + '/api/medium', {
      method: 'POST',
      headers: { origin: web, 'content-type': 'application/json' },
      body: JSON.stringify(body('HELLO GA')),
    });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('access-control-allow-origin')).toBe(web);
    expect(await res.text()).toContain('event: done');

    const health = await fetch(base + '/api/health', { headers: { origin: 'https://preview.example.app' } });
    expect(health.headers.get('access-control-allow-origin')).toBe('https://preview.example.app');

    const evil = await fetch(base + '/api/medium', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('behind one trusted proxy, the rate-limit key is the entry the proxy wrote, not one the client sent', () => {
    const req = (xff: string) => ({ headers: { 'x-forwarded-for': xff }, socket: { remoteAddress: '10.0.0.1' } }) as unknown as Parameters<typeof clientIp>[0];
    expect(clientIp(req('6.6.6.6, 203.0.113.9'), 1)).toBe('203.0.113.9');
    expect(clientIp(req('203.0.113.9'), 1)).toBe('203.0.113.9');
    expect(clientIp(req('6.6.6.6, 203.0.113.9, 198.51.100.2'), 2)).toBe('203.0.113.9');
    expect(clientIp(req('6.6.6.6'), 0)).toBe('10.0.0.1');
    expect(loadConfig({ TRUST_PROXY: '1' }).trustProxyHops).toBe(1);
    // DigitalOcean App Platform: X-Forwarded-For holds DO's ingress; the client is in do-connecting-ip.
    const doReq = { headers: { 'x-forwarded-for': '10.244.0.7', 'do-connecting-ip': '203.0.113.9' }, socket: { remoteAddress: '10.0.0.1' } } as unknown as Parameters<typeof clientIp>[0];
    expect(clientIp(doReq, 1, 'do-connecting-ip')).toBe('203.0.113.9');
    expect(loadConfig({ CLIENT_IP_HEADER: 'DO-Connecting-IP' }).clientIpHeader).toBe('do-connecting-ip');
  });

  it('without ALLOWED_ORIGIN no CORS header is sent (same-origin deployments only)', async () => {
    const base = await start({});
    const r = await fetch(base + '/api/health', { headers: { origin: 'https://other.example' } });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rate limiter refills over time', () => {
    let t = 0;
    const rl = new RateLimiter({ perMinute: 6, burst: 2, now: () => t });
    expect(rl.take('a')).toBe(0);
    expect(rl.take('a')).toBe(0);
    expect(rl.take('a')).toBeGreaterThan(0);
    t += 10_000;
    expect(rl.take('a')).toBe(0);
    expect(rl.take('b')).toBe(0);
  });
});
