import { SseParser, type MediumEvent, type MediumRequest } from '@ghostline/medium';
import { bridgeApiBase } from './bridgeUrl.ts';

export interface Health {
  enabled: boolean;
  provider: string | null;
  customEndpoint?: boolean;
  /** The provider can propose errands (LB-11); the page sends contacts only then. */
  errands?: boolean;
  /** The provider can propose bookings (LB-12); the page sends the calendar only then. */
  booking?: boolean;
}

export interface MediumClient {
  health(): Promise<Health>;
  /** POST one turn and call onEvent for each SSE event. Text only: no audio is ever sent (LB-6.1). */
  stream(req: MediumRequest, onEvent: (e: MediumEvent) => void, signal?: AbortSignal): Promise<void>;
}

/** HTTP client for the bridge. `base` is the API root, default `VITE_BRIDGE_URL` or `/api`. */
export function httpClient(base = bridgeApiBase()): MediumClient {
  return {
    async health() {
      const r = await fetch(`${base}/health`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`health ${r.status}`);
      return (await r.json()) as Health;
    },
    async stream(req, onEvent, signal) {
      const r = await fetch(`${base}/medium`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal,
      });
      if (!r.ok || !r.body) {
        let msg = `The Medium server answered ${r.status}.`;
        try {
          msg = ((await r.json()) as { error?: string }).error ?? msg;
        } catch {
          /* not JSON */
        }
        throw new Error(msg);
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      const parser = new SseParser();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const e of parser.push(dec.decode(value, { stream: true }))) onEvent(e);
      }
    },
  };
}
