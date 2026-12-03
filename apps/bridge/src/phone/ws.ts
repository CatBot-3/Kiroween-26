import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BridgeConfig } from '../config.ts';
import { runMediumTurn } from '../pipeline.ts';
import type { Provider } from '../providers/types.ts';
import { PhoneCall } from './call.ts';
import { connectTwiml, streamToken, validStreamToken, validTwilioSignature } from './twilio.ts';

export type PhoneLog = (e: { event: 'call-start' | 'call-end' | 'call-rejected'; reason?: string; seconds?: number; turns?: number }) => void;

const enabled = (c: BridgeConfig) => c.phoneEnabled && c.enabled;

/** POST /twilio/voice: validate the Twilio signature and answer with TwiML (PB-4.1). */
export async function handleVoiceWebhook(req: IncomingMessage, res: ServerResponse, config: BridgeConfig, body: string): Promise<number> {
  if (!enabled(config)) {
    res.writeHead(503, { 'content-type': 'text/plain' }).end('Phone bridge is turned off.');
    return 503;
  }
  const params = Object.fromEntries(new URLSearchParams(body));
  const url = `https://${config.publicHost}${req.url ?? '/twilio/voice'}`;
  const sig = req.headers['x-twilio-signature'];
  const ok = validTwilioSignature(config.twilioAuthToken, url, params, Array.isArray(sig) ? sig[0] : sig);
  if (!ok && !config.phoneAllowUnsigned) {
    res.writeHead(403, { 'content-type': 'text/plain' }).end('Bad signature.');
    return 403;
  }
  const callSid = params.CallSid ?? '';
  const twiml = connectTwiml(`wss://${config.publicHost}/twilio/media`, streamToken(config.phoneStreamSecret, callSid));
  res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' }).end(twiml);
  return 200;
}

interface TwilioIn {
  event: string;
  start?: { streamSid: string; callSid: string; customParameters?: Record<string, string> };
  media?: { payload: string; track?: string };
  mark?: { name: string };
}

/** WebSocket handling for /twilio/media (PB-3, PB-4.2, PB-4.3). */
export function createMediaServer(config: BridgeConfig, provider: Provider, log: PhoneLog) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  let active = 0;

  wss.on('connection', (ws: WebSocket) => {
    let call: PhoneCall | null = null;
    let started = 0;
    const end = (reason: string) => {
      if (call) {
        call.stop();
        log({ event: 'call-end', reason, seconds: Math.round((Date.now() - started) / 1000), turns: call.turns });
        call = null;
        active--;
      }
    };
    ws.on('message', (data) => {
      let msg: TwilioIn;
      try {
        msg = JSON.parse(String(data)) as TwilioIn;
      } catch {
        return;
      }
      if (msg.event === 'start' && msg.start && !call) {
        const { streamSid, callSid, customParameters } = msg.start;
        if (!validStreamToken(config.phoneStreamSecret, callSid, customParameters?.token)) {
          log({ event: 'call-rejected', reason: 'bad stream token' });
          ws.close(1008, 'bad token');
          return;
        }
        if (active >= config.phoneMaxCalls) {
          log({ event: 'call-rejected', reason: 'too many calls' });
          ws.close(1013, 'busy');
          return;
        }
        active++;
        started = Date.now();
        call = new PhoneCall({
          streamSid,
          mode: config.phoneMode,
          orgProfile: config.phoneOrgProfile || undefined,
          send: (m) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m)),
          runTurn: (req, emit, signal) => runMediumTurn(req, { provider, maxTokens: config.maxTokens, timeoutMs: config.timeoutMs, hybridRepair: config.repairHybrid }, emit, signal),
          hangUp: () => ws.close(1000, 'call ended'),
        });
        log({ event: 'call-start' });
        call.start();
      } else if (msg.event === 'media' && call && msg.media?.payload && (msg.media.track ?? 'inbound') === 'inbound') {
        call.onMedia(Buffer.from(msg.media.payload, 'base64'));
      } else if (msg.event === 'mark' && call && msg.mark?.name) {
        call.onMark(msg.mark.name);
      } else if (msg.event === 'stop') {
        end('stop');
      }
    });
    ws.on('close', () => end('close'));
    ws.on('error', () => end('error'));
  });

  return {
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
      if (!enabled(config)) {
        socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    },
    close() {
      wss.close();
    },
  };
}
