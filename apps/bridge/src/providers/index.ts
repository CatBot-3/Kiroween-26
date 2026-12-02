import type { BridgeConfig } from '../config.ts';
import { BedrockProvider } from './bedrock.ts';
import { MockProvider } from './mock.ts';
import type { Provider } from './types.ts';

export function makeProvider(config: BridgeConfig): Provider {
  return config.provider === 'bedrock'
    ? new BedrockProvider({ modelId: config.bedrockModelId, region: config.awsRegion })
    : new MockProvider({ ttftMs: config.mockTtftMs });
}
