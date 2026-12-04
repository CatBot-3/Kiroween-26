import { encodeCodes, textToCodes } from '@ghostline/modem';
import { simulateChannel } from '@ghostline/channel';
import type { ErrandState } from '@ghostline/medium';

/** The scripted errand call (decision 21): the request, then Y. */
export const ERRAND_CALL = {
  contact: 'ANNA',
  request: 'TELL ANNA I WILL BE LATE FOR DINNER GA',
  confirm: 'Y GA',
} as const;

const RATE = 8000;

/** Our encoder through the phone-line simulator at 24 dB SNR, so the demo decodes reliably. */
export function renderCaller(text: string, seed: number): { samples: Float32Array; sampleRate: number } {
  const clean = encodeCodes(textToCodes(text), { sampleRate: RATE });
  return { samples: simulateChannel(clean, RATE, { snrDb: 24 }, seed), sampleRate: RATE };
}

export interface ErrandCallPorts {
  /** Hang up any call, switch to Assistant mode, answer as AI; resolves when the disclosure is queued. */
  start(): Promise<void>;
  /** Play caller audio after our own transmission and its receive-mute tail. */
  playAfterUs(samples: Float32Array, sampleRate: number): Promise<unknown>;
  errandState(): ErrandState;
  /** Messages delivered to the simulated recipient so far. */
  delivered(): number;
  note(text: string): void;
  signal: AbortSignal;
}

async function waitFor(ok: () => boolean, ms: number, signal: AbortSignal): Promise<boolean> {
  const until = Date.now() + ms;
  while (!signal.aborted && Date.now() < until) {
    if (ok()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return !signal.aborted && ok();
}

/** "Simulate an errand call" (design "Browser"). Returns true when the message was delivered. */
export async function runErrandCall(p: ErrandCallPorts): Promise<boolean> {
  p.note('Simulated errand call: answering as AI (Assistant mode)…');
  await p.start();
  if (p.signal.aborted) return false;
  p.note(`Simulated caller types: ${ERRAND_CALL.request}`);
  const req = renderCaller(ERRAND_CALL.request, 21);
  await p.playAfterUs(req.samples, req.sampleRate);
  // The read-back is queued once the pending errand has its deadline (set when the burst is scheduled).
  const readBack = await waitFor(() => p.errandState().pending?.deadline != null, 45_000, p.signal);
  if (!readBack) {
    if (!p.signal.aborted) p.note('The errand demo stopped: the AI did not read a message back.');
    return false;
  }
  p.note(`The AI read the message back. Simulated caller types: ${ERRAND_CALL.confirm}`);
  const before = p.delivered();
  const yes = renderCaller(ERRAND_CALL.confirm, 22);
  await p.playAfterUs(yes.samples, yes.sampleRate);
  const sent = await waitFor(() => p.delivered() > before, 30_000, p.signal);
  if (!p.signal.aborted) p.note(sent ? 'Done: the message is in the Simulated recipient panel below.' : 'The errand demo stopped: the message was not confirmed.');
  return sent;
}
