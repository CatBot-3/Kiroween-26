import { TtyDecoder, type TtyEvent } from '@ghostline/modem';

/**
 * Decode a whole recording in 1 s chunks, reporting progress after each chunk.
 * Shared by the worker and by the synchronous fallback, so both give identical events.
 */
export function decodeInChunks(
  samples: Float32Array,
  sampleRate: number,
  onProgress?: (fraction: number) => void,
): TtyEvent[] {
  const dec = new TtyDecoder({ sampleRate, signalIntervalMs: 0 });
  const events: TtyEvent[] = [];
  const chunk = Math.max(128, Math.round(sampleRate));
  for (let i = 0; i < samples.length; i += chunk) {
    for (const e of dec.push(samples.subarray(i, i + chunk))) events.push(e);
    onProgress?.(Math.min(1, (i + chunk) / samples.length));
  }
  for (const e of dec.flush()) events.push(e);
  return events;
}
