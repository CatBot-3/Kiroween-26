import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { loadConfig } from '../config.ts';
import { MockProvider } from '../providers/mock.ts';
import { createBridge } from '../server.ts';
import { connectTwiml, streamToken, twilioSignature, validStreamToken, validTwilioSignature } from './twilio.ts';

describe('PB-4 Twilio signature and stream token', () => {
  const url = 'https://example.org/twilio/voice';
  const params = { CallSid: 'CA123', From: '+15550001111', To: '+15550002222' };

  it('signature follows the documented algorithm (URL + sorted name/value pairs, HMAC-SHA1, base64)', () => {
    const manual = createHmac('sha1', 'tok').update(url + 'CallSidCA123From+15550001111To+15550002222').digest('base64');
    expect(twilioSignature('tok', url, params)).toBe(manual);
  });

  it('accepts a valid signature and rejects tampering', () => {
    const sig = twilioSignature('tok', url, params);
    expect(validTwilioSignature('tok', url, params, sig)).toBe(true);
    expect(validTwilioSignature('tok', url, { ...params, To: '+15559999999' }, sig)).toBe(false);
    expect(validTwilioSignature('tok', url + '?x=1', params, sig)).toBe(false);
    expect(validTwilioSignature('other', url, params, sig)).toBe(false);
    expect(validTwilioSignature('tok', url, params, undefined)).toBe(false);
    expect(validTwilioSignature('', url, params, sig)).toBe(false);
  });

  it('stream token is bound to the call', () => {
    const t = streamToken('s', 'CA1');
    expect(validStreamToken('s', 'CA1', t)).toBe(true);
    expect(validStreamToken('s', 'CA2', t)).toBe(false);
    expect(validStreamToken('s', 'CA1', 'nope')).toBe(false);
  });

  it('TwiML connects the stream with the token and hangs up afterwards', () => {
    const x = connectTwiml('wss://h/twilio/media', 'abc');
    expect(x).toContain('<Connect><Stream url="wss://h/twilio/media"><Parameter name="token" value="abc"/></Stream></Connect><Hangup/>');
  });
});

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

async function start(env: Record<string, string>) {
  const config = loadConfig({ MEDIUM_ENABLED: 'true', PHONE_ENABLED: 'true', TWILIO_AUTH_TOKEN: 'tok', PUBLIC_HOST: 'example.org', ...env });
  server = createBridge({ config, provider: new MockProvider({ ttftMs: 0, tokenMs: 0 }), log: () => {}, phoneLog: () => {} });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return (server.address() as AddressInfo).port;
}

describe('PB-4 server routes', () => {
  it('webhook: 403 without a valid signature, TwiML with one; 503 when the phone kill switch is off', async () => {
    const port = await start({});
    const body = 'CallSid=CA9&From=%2B1555';
    const post = (sig?: string) =>
      fetch(`http://127.0.0.1:${port}/twilio/voice`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(sig ? { 'x-twilio-signature': sig } : {}) }, body });
    expect((await post()).status).toBe(403);
    const sig = twilioSignature('tok', 'https://example.org/twilio/voice', { CallSid: 'CA9', From: '+1555' });
    const ok = await post(sig);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain(streamToken('tok', 'CA9'));
    server!.close();
    const port2 = await start({ PHONE_ENABLED: 'false' });
    expect((await fetch(`http://127.0.0.1:${port2}/twilio/voice`, { method: 'POST', body })).status).toBe(503);
  });

  it('media stream: bad token is closed with 1008; good token gets the disclosure as audio', async () => {
    const port = await start({});
    const open = () => new WebSocket(`ws://127.0.0.1:${port}/twilio/media`);
    const startMsg = (token: string) =>
      JSON.stringify({ event: 'start', start: { streamSid: 'MZ1', callSid: 'CA1', customParameters: { token } }, streamSid: 'MZ1' });

    const bad = open();
    const code = await new Promise<number>((resolve) => {
      bad.on('open', () => bad.send(startMsg('wrong')));
      bad.on('close', (c) => resolve(c));
    });
    expect(code).toBe(1008);

    const good = open();
    const got = await new Promise<{ media: number; mark: number }>((resolve) => {
      const n = { media: 0, mark: 0 };
      good.on('open', () => good.send(startMsg(streamToken('tok', 'CA1'))));
      good.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.event === 'media') n.media++;
        if (m.event === 'mark') {
          n.mark++;
          resolve(n);
        }
      });
    });
    good.close();
    // DISCLOSURE is 50 characters: about 9 s of audio, 20 ms per frame.
    expect(got.media).toBeGreaterThan(300);
    expect(got.mark).toBe(1);
  });
});
