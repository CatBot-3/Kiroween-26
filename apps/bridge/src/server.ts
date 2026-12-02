import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { LIMITS, formatSse, validateRequest } from '@ghostline/medium';
import type { BridgeConfig } from './config.ts';
import { runMediumTurn } from './pipeline.ts';
import { RateLimiter } from './rateLimit.ts';
import type { Provider } from './providers/types.ts';
import { createMediaServer, handleVoiceWebhook, type PhoneLog } from './phone/ws.ts';

export type LogFn = (entry: { method: string; path: string; status: number; ms: number; mode?: string }) => void;

/** One line per request, no content and no IP (LB-6.3). */
export const defaultLog: LogFn = (e) => console.log(JSON.stringify({ t: new Date().toISOString(), ...e }));

export interface BridgeDeps {
  config: BridgeConfig;
  provider: Provider;
  log?: LogFn;
  limiter?: RateLimiter;
  phoneLog?: PhoneLog;
}

function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

class TooLarge extends Error {}

function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new TooLarge());
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
}

export function createBridge({ config, provider, log = defaultLog, limiter, phoneLog }: BridgeDeps): Server {
  const rl = limiter ?? new RateLimiter({ perMinute: config.ratePerMinute, burst: config.burst });
  const media = createMediaServer(config, provider, phoneLog ?? ((e) => console.log(JSON.stringify({ t: new Date().toISOString(), ...e }))));

  const server = createServer(async (req, res) => {
    const start = Date.now();
    const path = (req.url ?? '/').split('?')[0];
    let mode: string | undefined;
    const done = (status: number) => log({ method: req.method ?? '', path, status, ms: Date.now() - start, mode });

    if (config.allowedOrigin) {
      res.setHeader('access-control-allow-origin', config.allowedOrigin);
      res.setHeader('vary', 'origin');
    }
    if (req.method === 'OPTIONS' && config.allowedOrigin) {
      res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' });
      res.end();
      return done(204);
    }

    if (req.method === 'GET' && path === '/api/health') {
      json(res, 200, { enabled: config.enabled, provider: config.enabled ? provider.name : null });
      return done(200);
    }

    if (path === '/twilio/voice' && req.method === 'POST') {
      let body = '';
      try {
        body = await readBody(req, LIMITS.bodyBytes);
      } catch {
        json(res, 413, { error: 'Request too large.' });
        return done(413);
      }
      return done(await handleVoiceWebhook(req, res, config, body));
    }

    if (path !== '/api/medium') {
      json(res, 404, { error: 'not found' });
      return done(404);
    }
    if (req.method !== 'POST') {
      json(res, 405, { error: 'use POST' }, { allow: 'POST' });
      return done(405);
    }

    // Kill switch first: the body is discarded unread (LB-5).
    if (!config.enabled) {
      req.resume();
      json(res, 503, { error: 'Medium mode is turned off on this server.' });
      return done(503);
    }

    const wait = rl.take(clientIp(req, config.trustProxy));
    if (wait > 0) {
      req.resume();
      json(res, 429, { error: 'Too many requests. Please wait and try again.' }, { 'retry-after': String(wait) });
      return done(429);
    }

    let body: unknown;
    try {
      body = JSON.parse(await readBody(req, LIMITS.bodyBytes));
    } catch (err) {
      if (err instanceof TooLarge) {
        json(res, 413, { error: 'Request too large.' });
        return done(413);
      }
      json(res, 400, { error: 'Body must be JSON.' });
      return done(400);
    }
    const v = validateRequest(body);
    if (!v.ok) {
      json(res, 400, { error: v.error });
      return done(400);
    }
    mode = v.value.mode;

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    await runMediumTurn(v.value, { provider, maxTokens: config.maxTokens, timeoutMs: config.timeoutMs }, (e) => res.write(formatSse(e)), ac.signal);
    res.end();
    done(200);
  });

  server.on('upgrade', (req, socket, head) => {
    if ((req.url ?? '').split('?')[0] === '/twilio/media') media.handleUpgrade(req, socket, head);
    else socket.destroy();
  });
  server.on('close', () => media.close());
  return server;
}
