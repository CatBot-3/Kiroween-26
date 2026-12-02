import type { TtyEvent } from '@ghostline/modem';
import { decodeInChunks } from './decodeChunks.ts';
import type { DecodeMessage } from './decode.worker.ts';

export type Decoder = (samples: Float32Array, sampleRate: number, onProgress: (f: number) => void) => Promise<TtyEvent[]>;

/** Decode off the main thread in a Web Worker; falls back to the main thread if workers are unavailable. */
export const decodeInWorker: Decoder = (samples, sampleRate, onProgress) => {
  if (typeof Worker === 'undefined') return Promise.resolve(decodeInChunks(samples, sampleRate, onProgress));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<DecodeMessage>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.fraction);
      else {
        worker.terminate();
        if (m.type === 'done') resolve(m.events);
        else reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Decoder worker failed'));
    };
    // Copy, then transfer the copy, so the caller keeps its samples.
    const copy = samples.slice();
    worker.postMessage({ samples: copy, sampleRate }, [copy.buffer]);
  });
};
