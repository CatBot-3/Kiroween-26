import type { Provider, ProviderRequest } from './types.ts';
import { ProviderError, errorDetail, readSse } from './sse.ts';

/** API version header; the value shown in Anthropic's streaming docs on 2026-12-02. Override with ANTHROPIC_VERSION. */
export const DEFAULT_ANTHROPIC_VERSION = '2026-10-21';

export interface AnthropicOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  version?: string;
  fetch?: typeof fetch;
}

/**
 * Anthropic Messages API, streaming. Text arrives as `content_block_delta` events
 * with `delta.type === 'text_delta'`; `error` events end the stream with an error;
 * `ping` and unknown events are ignored.
 */
export class AnthropicProvider implements Provider {
  readonly name = 'anthropic';
  readonly model: string;
  private readonly o: AnthropicOptions;

  constructor(o: AnthropicOptions) {
    if (!o.apiKey) throw new Error('Anthropic: API key is missing');
    if (!o.model) throw new Error('Anthropic: MEDIUM_MODEL is required');
    this.o = o;
    this.model = o.model;
  }

  async *stream({ system, user, maxTokens, signal }: ProviderRequest): AsyncIterable<string> {
    const f = this.o.fetch ?? fetch;
    const res = await f(`${this.o.baseUrl.replace(/\/+$/, '')}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.o.apiKey,
        'anthropic-version': this.o.version || DEFAULT_ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: this.o.model,
        system,
        messages: [{ role: 'user', content: user }],
        max_tokens: maxTokens,
        stream: true,
      }),
      signal,
    });
    if (!res.ok || !res.body) throw new ProviderError('Anthropic', res.status, await errorDetail(res));
    for await (const { event, data } of readSse(res.body)) {
      if (event === 'message_stop') return;
      if (event !== 'content_block_delta' && event !== 'error') continue;
      let j: { delta?: { type?: string; text?: string }; error?: { message?: string } };
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (event === 'error') throw new ProviderError('Anthropic', 200, j.error?.message ?? 'stream error');
      if (j.delta?.type === 'text_delta' && j.delta.text) yield j.delta.text;
    }
  }
}
