/// <reference lib="webworker" />
import { decodeInChunks } from './decodeChunks.ts';

export type DecodeRequest = { samples: Float32Array; sampleRate: number };
export type DecodeMessage =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; events: ReturnType<typeof decodeInChunks> }
  | { type: 'error'; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (e: MessageEvent<DecodeRequest>) => {
  try {
    let last = 0;
    const events = decodeInChunks(e.data.samples, e.data.sampleRate, (fraction) => {
      // Throttle progress messages to about 1% steps.
      if (fraction - last >= 0.01 || fraction === 1) {
        last = fraction;
        scope.postMessage({ type: 'progress', fraction } satisfies DecodeMessage);
      }
    });
    scope.postMessage({ type: 'done', events } satisfies DecodeMessage);
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies DecodeMessage);
  }
};
