// PB-1.2: SIMULATED phone call (proxy for the real call in PB-1.1). A fake Twilio
// side plays our outbound audio in real time, echoes 10% of it back on the inbound
// track (line echo), returns marks when audio has played, and sends the caller's
// TTY turns as mu-law frames after a 20 dB phone channel.
import { describe, expect, it } from 'vitest';
import { cer, decodeSamples, encodeText, eventsToText, normalizeForTty } from '@ghostline/modem';
import { muLawDecode, muLawEncode, simulateChannel } from '@ghostline/channel';
import { DISCLOSURE, EMERGENCY_MESSAGE, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { runMediumTurn } from '../pipeline.ts';
import { MockProvider } from '../providers/mock.ts';
import { PhoneCall, type TwilioOut } from './call.ts';

const FRAME = 160;
const tick = () => new Promise((r) => setImmediate(r));

async function simulateCall(callerTurns: string[]) {
  const outbound: number[] = []; // mu-law bytes queued at "Twilio"
  const pendingMarks: Array<{ at: number; name: string }> = [];
  const played: number[] = [];
  let hungUp = false;
  const provider = new MockProvider({ ttftMs: 0, tokenMs: 0 });
  const call = new PhoneCall({
    streamSid: 'MZtest',
    mode: 'assistant',
    send: (m: TwilioOut) => {
      if (m.event === 'media') outbound.push(...Buffer.from(m.media.payload, 'base64'));
      else pendingMarks.push({ at: played.length + outbound.length, name: m.mark.name });
    },
    runTurn: (req: MediumRequest, emit: (e: MediumEvent) => void, signal: AbortSignal) =>
      runMediumTurn(req, { provider, maxTokens: 160, timeoutMs: 5000 }, emit, signal),
    hangUp: () => {
      hungUp = true;
    },
  });
  call.start();

  /** Advance one 20 ms frame: play outbound, mix echo, deliver inbound. */
  const step = async (inbound: Float32Array) => {
    const out = outbound.splice(0, FRAME);
    played.push(...out);
    const echo = out.length ? muLawDecode(Uint8Array.from(out)) : new Float32Array(0);
    const mixed = new Float32Array(FRAME);
    for (let i = 0; i < FRAME; i++) mixed[i] = (inbound[i] ?? 0) + 0.1 * (echo[i] ?? 0);
    call.onMedia(Buffer.from(muLawEncode(mixed)));
    while (pendingMarks.length && pendingMarks[0].at <= played.length) call.onMark(pendingMarks.shift()!.name);
    await tick();
  };
  const silence = new Float32Array(FRAME);
  const idle = async (seconds: number) => {
    for (let i = 0; i < seconds * 50; i++) await step(silence);
  };
  const waitForQuiet = async () => {
    // Caller waits until our reply has finished playing, like a person waiting for GA.
    for (let i = 0; i < 3000 && (outbound.length || pendingMarks.length || i < 25); i++) await step(silence);
    await idle(0.5);
  };

  await waitForQuiet();
  for (const [i, text] of callerTurns.entries()) {
    const tx = simulateChannel(encodeText(text, { sampleRate: 8000 }), 8000, { snrDb: 20 }, 300 + i);
    for (let k = 0; k < tx.length; k += FRAME) await step(tx.subarray(k, k + FRAME));
    await idle(1.5); // turn settles; the bridge answers
    await waitForQuiet();
    if (hungUp) break;
  }
  const ourText = eventsToText(decodeSamples(muLawDecode(Uint8Array.from(played)), { sampleRate: 8000 }));
  return { call, ourText, hungUp };
}

describe('PB-1.2 simulated phone call (proxy; the real call PB-1.1 is manual)', () => {
  it('3 turns: disclosure first, caller CER <= 5%, every reply ends with GA, no self-decoding', async () => {
    const turns = ['HELLO IS THIS THE LIBRARY GA', 'WHAT TIME DO YOU OPEN ON SATURDAY GA', 'OK THANKS BYE SK'];
    const { call, ourText } = await simulateCall(turns);
    expect(call.transcript[0]).toBe(DISCLOSURE);
    expect(ourText.startsWith(DISCLOSURE)).toBe(true);
    expect(call.callerTurns).toHaveLength(3);
    let errors = 0, chars = 0;
    call.callerTurns.forEach((t, i) => {
      const r = cer(normalizeForTty(turns[i]).text, t.trim());
      errors += r.errors;
      chars += r.length;
    });
    expect(errors / chars).toBeLessThanOrEqual(0.05);
    // Our own tones, echoed on the inbound track, were never decoded as caller text.
    for (const t of call.callerTurns) expect(t).not.toContain('DEMO');
    const replies = ourText.split(/(?<= GA)/).map((s) => s.trim()).filter(Boolean);
    expect(replies.length).toBeGreaterThanOrEqual(4); // disclosure + 3 replies
    for (const r of replies) expect(r.endsWith('GA')).toBe(true);
  }, 120_000);

  it('PB-2: an emergency turn gets the 911 message and the call hangs up after it plays', async () => {
    const { call, ourText, hungUp } = await simulateCall(['MY WIFE CANT BREATHE PLEASE SEND AN AMBULENCE GA', 'HELLO GA']);
    expect(call.transcript).toContain(EMERGENCY_MESSAGE);
    expect(ourText).toContain(EMERGENCY_MESSAGE);
    expect(hungUp).toBe(true);
    expect(call.callerTurns).toHaveLength(1);
  }, 120_000);
});
