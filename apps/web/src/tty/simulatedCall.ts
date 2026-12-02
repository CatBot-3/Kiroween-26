/** Scripted demo call for "Simulate incoming call" (virtual-tty VT-2). */

export type ScriptStep = { side: 'caller'; fixture: number } | { side: 'reply'; text: string };

/** Caller turns come from fixtures/call-turn{1,2,3}_ghostline_8k.wav (see app/samples.ts). */
export const SCRIPT: ScriptStep[] = [
  { side: 'caller', fixture: 0 },
  { side: 'reply', text: 'HI SAM THIS IS THE CLINIC. WHAT CAN I DO FOR YOU GA' },
  { side: 'caller', fixture: 1 },
  { side: 'reply', text: 'YES 3 PM FRIDAY IS BOOKED GA' },
  { side: 'caller', fixture: 2 },
  { side: 'reply', text: 'BYE SK' },
];

export interface SimDeps {
  /** Play caller turn i into the decoder and speakers; resolves with seconds until it ends. */
  playCaller(i: number): Promise<number>;
  /** Send a scripted reply as tones; resolves with seconds until it ends. */
  sendReply(text: string): Promise<number>;
  /** Manual mode: resolves when the user has sent a turn ending in GA or SK. */
  waitForUserTurn(signal: AbortSignal): Promise<void>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

export interface SimOptions {
  manual?: boolean;
  signal: AbortSignal;
  onStep?(index: number, step: ScriptStep): void;
  /** Pause after each turn before the other side starts, ms. */
  pauseMs?: number;
}

export class SimAborted extends Error {}

export const abortableSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new SimAborted());
    const id = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(id);
      reject(new SimAborted());
    }, { once: true });
  });

/** Run the script. Rejects with SimAborted when the signal aborts. */
export async function runSimulatedCall(deps: SimDeps, opts: SimOptions): Promise<void> {
  const pause = opts.pauseMs ?? 800;
  for (let i = 0; i < SCRIPT.length; i++) {
    if (opts.signal.aborted) throw new SimAborted();
    const step = SCRIPT[i];
    opts.onStep?.(i, step);
    if (step.side === 'caller') {
      const secs = await deps.playCaller(step.fixture);
      await deps.sleep(secs * 1000 + pause, opts.signal);
    } else if (opts.manual) {
      await deps.waitForUserTurn(opts.signal);
      await deps.sleep(pause, opts.signal);
    } else {
      const secs = await deps.sendReply(step.text);
      await deps.sleep(secs * 1000 + pause, opts.signal);
    }
  }
}
