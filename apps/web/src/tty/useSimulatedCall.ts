import { useEffect, useRef, useState } from 'react';
import { decodeWav } from '@ghostline/modem';
import type { TtyLineApi } from '../audio/useTtyLine.ts';
import { SCRIPTED_CALL } from '../app/samples.ts';
import { abortableSleep, runSimulatedCall, SimAborted } from './simulatedCall.ts';

export interface SimulatedCall {
  running: boolean;
  status: string;
  start(): Promise<void>;
  stop(): void;
}

/** The scripted caller from VT-2, shared by /tty and /live (voice-mode VM-6). */
export function useSimulatedCall(
  api: TtyLineApi,
  opts: { manual: boolean; yourTurn?: string; onStop?(): void },
): SimulatedCall {
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const turnsRef = useRef(api.turns);
  turnsRef.current = api.turns;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => () => abortRef.current?.abort(), []);

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    api.hangUp();
    optsRef.current.onStop?.();
    setRunning(false);
    setStatus('Simulated call stopped.');
  };

  const start = async () => {
    if (running) return;
    api.hangUp();
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setStatus('Incoming call…');
    const line = api.line();
    const secondsUntil = (end: number) => Math.max(0, end - line.ctx.currentTime);
    const manual = optsRef.current.manual;
    const replies = () => turnsRef.current.filter((t) => t.who === 'us' && /(GA|SK)$/.test(t.text.trim())).length;
    // Counted when the caller's turn starts, so a reply given before the script reaches "your turn" still counts.
    let repliesBefore = replies();
    try {
      await runSimulatedCall(
        {
          playCaller: async (i) => {
            const bytes = new Uint8Array(await (await fetch(SCRIPTED_CALL[i].url)).arrayBuffer());
            const { samples, sampleRate } = decodeWav(bytes);
            const r = await api.playIncoming(samples, sampleRate);
            return r ? secondsUntil(r.end) : 0;
          },
          sendReply: async (text) => {
            const b = await api.send(text);
            return b ? secondsUntil(b.end) + 0.3 : 0;
          },
          // Like a real caller, wait until our reply has finished playing: a spoken reply can take
          // several seconds at 45.45 baud, and the receiver is muted while it plays.
          waitForUserTurn: async (signal) => {
            while (replies() <= repliesBefore || line.txPending > 0) await abortableSleep(200, signal);
          },
          sleep: abortableSleep,
        },
        {
          signal: ac.signal,
          manual,
          onStep: (_i, step) => {
            if (step.side === 'caller') repliesBefore = replies();
            setStatus(
              step.side === 'caller'
                ? 'Caller is typing…'
                : manual
                  ? (optsRef.current.yourTurn ?? 'Your turn: type a reply and end it with GA.')
                  : 'Replying…',
            );
          },
        },
      );
      setStatus('Call ended (SK).');
    } catch (err) {
      if (!(err instanceof SimAborted)) setStatus(`The simulated call failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setRunning(false);
    }
  };

  return { running, status, start, stop };
}
