import type { MediumRequest } from '@ghostline/medium';

export interface ProviderRequest {
  system: string;
  user: string;
  /** The validated request, for providers that need structure (the mock). */
  request: MediumRequest;
  maxTokens: number;
  signal: AbortSignal;
}

/** A streaming LLM provider. Yields text deltas. */
export interface Provider {
  readonly name: string;
  stream(req: ProviderRequest): AsyncIterable<string>;
}
