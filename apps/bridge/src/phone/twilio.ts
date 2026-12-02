import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Twilio request signature (X-Twilio-Signature): base64 HMAC-SHA1 with the auth
 * token over the full URL followed by the POST parameters sorted by name, each
 * written as name + value.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function validTwilioSignature(authToken: string, url: string, params: Record<string, string>, signature: string | undefined): boolean {
  if (!authToken || !signature) return false;
  return safeEqual(twilioSignature(authToken, url, params), signature);
}

/** Per-call token passed to the media stream as a custom parameter (PB-4.2). */
export function streamToken(secret: string, callSid: string): string {
  return createHmac('sha256', secret).update(`stream:${callSid}`).digest('hex');
}

export function validStreamToken(secret: string, callSid: string, token: unknown): boolean {
  return typeof token === 'string' && !!secret && !!callSid && safeEqual(streamToken(secret, callSid), token);
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);

/** TwiML that connects the call to our media WebSocket, then hangs up when the stream ends. */
export function connectTwiml(wssUrl: string, token: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<Response><Connect><Stream url="${xml(wssUrl)}"><Parameter name="token" value="${xml(token)}"/></Stream></Connect><Hangup/></Response>`
  );
}
