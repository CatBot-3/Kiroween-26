import { BOOK_APPOINTMENT_TOOL } from '../bookingTool.ts';
import { SEND_MESSAGE_TOOL } from '../errandTool.ts';
import type { BookingAction, Provider, ProviderAction, ProviderItem, ProviderRequest } from './types.ts';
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
/** Tool arguments as an action: parsed JSON with `to` and `text`, or invalid. */
export function argsToAction(args: unknown): ProviderAction {
  let v: unknown = args;
  if (typeof args === 'string') {
    try {
      v = JSON.parse(args.trim() || '{}');
    } catch {
      return { invalid: true };
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { invalid: true };
  const o = v as Record<string, unknown>;
  return { to: o.to, text: o.text };
}

/** Tool arguments as a booking: parsed JSON with `slot`, `name` and `reason`, or invalid (LB-12.8). */
export function argsToBooking(args: unknown): BookingAction {
  const a = argsToAction(args);
  if ('invalid' in a) return a;
  let v: unknown = args;
  if (typeof args === 'string') v = JSON.parse(args.trim() || '{}');
  const o = v as Record<string, unknown>;
  return { slot: o.slot, name: o.name, reason: o.reason };
}

/** One finished tool call as a stream item, or null for a tool GhostLine does not offer. */
export function toolItem(name: string, args: unknown): ProviderItem | null {
  if (name === SEND_MESSAGE_TOOL) return { action: argsToAction(args) };
  if (name === BOOK_APPOINTMENT_TOOL) return { booking: argsToBooking(args) };
  return null;
}

export class OpenAICompatProvider implements Provider {
  readonly name: string;
  /** Errands through native tool calling (LB-11.6, option B). */
  readonly errands = 'tools' as const;
  /** Bookings through native tool calling (LB-12.8, task 18.5). */
  readonly booking = 'tools' as const;
  readonly model: string;
  private readonly o: OpenAICompatOptions;

  constructor(o: OpenAICompatOptions) {
    if (!o.apiKey) throw new Error(`${o.label}: API key is missing`);
    if (!o.model) throw new Error(`${o.label}: MEDIUM_MODEL is required`);
    this.o = o;
    this.name = o.name;
    this.model = o.model;
  }

  async *stream({ system, user, maxTokens, signal, tools }: ProviderRequest): AsyncIterable<ProviderItem> {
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
        ...(tools?.length
          ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })), tool_choice: 'auto' }
          : {}),
      }),
      signal,
    });
    if (!res.ok || !res.body) throw new ProviderError(this.o.label, res.status, await errorDetail(res));
    // Tool-call fragments by index (Gemini may omit the index: taken as 0).
    const calls = new Map<number, { name: string; args: string }>();
    let flushed = false;
    const flush = (): ProviderItem | null => {
      if (flushed) return null;
      flushed = true;
      // The first call to a tool GhostLine offers (send_message or book_appointment).
      for (const [, c] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
        const item = toolItem(c.name, c.args);
        if (item) return item;
      }
      return null;
    };
    for await (const { data } of readSse(res.body)) {
      if (data === '[DONE]') break;
      let j: {
        choices?: Array<{
          delta?: { content?: string | null; tool_calls?: Array<{ index?: number; function?: { name?: string; arguments?: unknown } }> };
          finish_reason?: string | null;
        }>;
        error?: { message?: string };
      };
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (j.error) throw new ProviderError(this.o.label, 200, j.error.message ?? 'stream error');
      const choice = j.choices?.[0];
      const t = choice?.delta?.content;
      if (t) yield t;
      for (const tc of choice?.delta?.tool_calls ?? []) {
        const i = tc.index ?? 0;
        const c = calls.get(i) ?? { name: '', args: '' };
        if (tc.function?.name) c.name = tc.function.name;
        const a = tc.function?.arguments;
        if (typeof a === 'string') c.args += a;
        else if (a && typeof a === 'object') c.args = JSON.stringify(a);
        calls.set(i, c);
      }
      if (choice?.finish_reason && calls.size) {
        const item = flush();
        if (item) yield item;
      }
    }
    const item = flush();
    if (item) yield item;
  }
}
