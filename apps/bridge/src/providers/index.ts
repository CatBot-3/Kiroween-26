import type { BridgeConfig } from '../config.ts';
import { AnthropicProvider } from './anthropic.ts';
import { BedrockProvider } from './bedrock.ts';
import { PROVIDERS } from './catalog.ts';
import { MockProvider } from './mock.ts';
import { OpenAICompatProvider } from './openaiCompat.ts';
import type { Provider } from './types.ts';

/** Problems that stop the configured provider from working, each with what to do. Empty when usable. */
export function configProblems(c: BridgeConfig): string[] {
  const info = PROVIDERS[c.provider];
  const out: string[] = [];
  if (info.keyEnv && !c.apiKey) out.push(`${info.keyEnv} is not set. Run "pnpm bridge:setup" or add it to apps/bridge/.env. Get a key at ${info.keyUrl}.`);
  if (info.kind !== 'mock' && !c.model) out.push(`MEDIUM_MODEL is not set. Pick a model name from ${info.modelsUrl}.`);
  return out;
}

export function makeProvider(c: BridgeConfig, fetchImpl?: typeof fetch): Provider {
  const problems = configProblems(c);
  if (problems.length) throw new Error(problems.join(' '));
  const info = PROVIDERS[c.provider];
  switch (info.kind) {
    case 'mock':
      return new MockProvider({ ttftMs: c.mockTtftMs });
    case 'bedrock':
      return new BedrockProvider({ modelId: c.model, region: c.awsRegion });
    case 'anthropic':
      return new AnthropicProvider({ baseUrl: c.baseUrl, apiKey: c.apiKey, model: c.model, version: c.anthropicVersion, fetch: fetchImpl });
    case 'openai-compat':
      return new OpenAICompatProvider({
        name: info.id,
        label: info.label,
        baseUrl: c.baseUrl,
        apiKey: c.apiKey,
        model: c.model,
        maxTokensField: info.maxTokensField!,
        extraBody: info.extraBody,
        fetch: fetchImpl,
      });
  }
}
