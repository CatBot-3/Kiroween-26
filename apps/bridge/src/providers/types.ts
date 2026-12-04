import type { MediumRequest } from '@ghostline/medium';
import type { ToolSpec } from '../errandTool.ts';

export interface ProviderRequest {
  system: string;
  user: string;
  /** The validated request, for providers that need structure (the mock). */
  request: MediumRequest;
  maxTokens: number;
  signal: AbortSignal;
  /** Tools to offer (errands, LB-11). Only adapters with `errands: 'tools'` send them. */
  tools?: ToolSpec[];
}

/**
 * A proposed errand (LB-11.6): `to` and `text` are unchecked; the pipeline runs checkProposal.
 * `invalid` when a model's tool arguments could not be parsed.
 */
export type ProviderAction = { to: unknown; text: unknown } | { invalid: true };
/** One stream item: a text delta, or an errand action. */
export type ProviderItem = string | { action: ProviderAction };
/** A streaming LLM provider. Yields text deltas and, for errands, actions. */
export interface Provider {
  readonly name: string;
  /** How this provider proposes errands: rules (mock), native tool calls, or not at all. */
  readonly errands?: 'rules' | 'tools';
  stream(req: ProviderRequest): AsyncIterable<ProviderItem>;
}
