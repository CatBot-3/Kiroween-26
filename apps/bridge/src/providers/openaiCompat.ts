import type { Provider, ProviderRequest } from './types.ts';
import { ProviderError, errorDetail, readSse } from './sse.ts';

export interface OpenAICompatOptions {
  name: string;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  extraBody?: Record<string, unknown>;
  fetch?: typeof fetch;
}

/**
 * OpenAI-style streaming chat completions. Covers OpenAI, DeepSeek and Gemini
 * (OpenAI-compatible endpoint). Text arrives in choices[0].delta.content; the
 * stream ends with `data: [DONE]`. Reasoning text (reasoning_content) is ignored.
 */
export class OpenAICompatProvider implements Provider {
  readonly name: string;
  readonly model: string;
  private readonly o: OpenAICompatOptions;

  constructor(o: OpenAICompatOptions) {
    if (!o.apiKey) throw new Error(`${o.label}: API key is missing`);
    if (!o.model) throw new Error(`${o.label}: MEDIUM_MODEL is required`);
    this.o = o;
    this.name = o.name;
    this.model = o.model;
  }

  async *stream({ system, user, maxTokens, signal }: ProviderRequest): AsyncIterable<string> {
    const f = this.o.fetch ?? fetch;
    const res = await f(`${this.o.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.o.apiKey}` },
      body: JSON.stringify({
        model: this.o.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        stream: true,
        [this.o.maxTokensField]: maxTokens,
        ...this.o.extraBody,
      }),
      signal,
    });
    if (!res.ok || !res.body) throw new ProviderError(this.o.label, res.status, await errorDetail(res));
    for await (const { data } of readSse(res.body)) {
      if (data === '[DONE]') return;
      let j: { choices?: Array<{ delta?: { content?: string | null } }>; error?: { message?: string } };
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (j.error) throw new ProviderError(this.o.label, 200, j.error.message ?? 'stream error');
      const t = j.choices?.[0]?.delta?.content;
      if (t) yield t;
    }
  }
}
