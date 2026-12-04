import { toolItem } from './openaiCompat.ts';
import type { Provider, ProviderItem, ProviderRequest } from './types.ts';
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
  /** Errands through native tool use (LB-11.6, option B). */
  readonly errands = 'tools' as const;
  /** Bookings through native tool use (LB-12.8, task 18.5). */
  readonly booking = 'tools' as const;
  readonly model: string;
  private readonly o: AnthropicOptions;

  constructor(o: AnthropicOptions) {
    if (!o.apiKey) throw new Error('Anthropic: API key is missing');
    if (!o.model) throw new Error('Anthropic: MEDIUM_MODEL is required');
    this.o = o;
    this.model = o.model;
  }

  async *stream({ system, user, maxTokens, signal, tools }: ProviderRequest): AsyncIterable<ProviderItem> {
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
        ...(tools?.length
          ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })), tool_choice: { type: 'auto' } }
          : {}),
      }),
      signal,
    });
    if (!res.ok || !res.body) throw new ProviderError('Anthropic', res.status, await errorDetail(res));
    // tool_use blocks by content index: input arrives as partial JSON, complete at content_block_stop.
    const tools_ = new Map<number, { name: string; json: string }>();
    for await (const { event, data } of readSse(res.body)) {
      if (event === 'message_stop') return;
      if (event !== 'content_block_delta' && event !== 'content_block_start' && event !== 'content_block_stop' && event !== 'error') continue;
      let j: {
        index?: number;
        content_block?: { type?: string; name?: string };
        delta?: { type?: string; text?: string; partial_json?: string };
        error?: { message?: string };
      };
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (event === 'error') throw new ProviderError('Anthropic', 200, j.error?.message ?? 'stream error');
      const i = j.index ?? 0;
      if (event === 'content_block_start') {
        if (j.content_block?.type === 'tool_use') tools_.set(i, { name: j.content_block.name ?? '', json: '' });
        continue;
      }
      if (event === 'content_block_stop') {
        const t = tools_.get(i);
        tools_.delete(i);
        const item = t ? toolItem(t.name, t.json) : null;
        if (item) yield item;
        continue;
      }
      if (j.delta?.type === 'text_delta' && j.delta.text) yield j.delta.text;
      else if (j.delta?.type === 'input_json_delta' && tools_.has(i)) tools_.get(i)!.json += j.delta.partial_json ?? '';
    }
  }
}
