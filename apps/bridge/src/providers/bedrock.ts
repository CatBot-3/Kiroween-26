import type { Provider, ProviderRequest } from './types.ts';

/**
 * Amazon Bedrock via the Converse streaming API (decision 4, default pending owner).
 * Credentials come from the standard AWS chain (env vars, profile or role) on the
 * server only. The SDK is imported lazily so the mock path never loads it.
 * Not exercised by automated tests: no credentials are used in this project's runs.
 */
export class BedrockProvider implements Provider {
  readonly name = 'bedrock';
  private readonly modelId: string;
  private readonly region: string | undefined;
  private client: unknown = null;

  constructor(opts: { modelId: string; region?: string }) {
    if (!opts.modelId) throw new Error('BEDROCK_MODEL_ID is required for MEDIUM_PROVIDER=bedrock');
    this.modelId = opts.modelId;
    this.region = opts.region;
  }

  async *stream({ system, user, maxTokens, signal }: ProviderRequest): AsyncIterable<string> {
    const sdk = await import('@aws-sdk/client-bedrock-runtime');
    if (!this.client) this.client = new sdk.BedrockRuntimeClient({ region: this.region });
    const client = this.client as InstanceType<typeof sdk.BedrockRuntimeClient>;
    const out = await client.send(
      new sdk.ConverseStreamCommand({
        modelId: this.modelId,
        system: [{ text: system }],
        messages: [{ role: 'user', content: [{ text: user }] }],
        inferenceConfig: { maxTokens, temperature: 0.3 },
      }),
      { abortSignal: signal },
    );
    if (!out.stream) return;
    for await (const ev of out.stream) {
      const t = ev.contentBlockDelta?.delta?.text;
      if (t) yield t;
    }
  }
}
