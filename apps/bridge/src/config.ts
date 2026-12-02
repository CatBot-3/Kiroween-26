export interface BridgeConfig {
  enabled: boolean;
  provider: 'mock' | 'bedrock';
  port: number;
  maxTokens: number;
  ratePerMinute: number;
  burst: number;
  trustProxy: boolean;
  allowedOrigin: string | null;
  timeoutMs: number;
  bedrockModelId: string;
  awsRegion: string | undefined;
  mockTtftMs: number;
}

/** All settings from the server environment. Secrets are never read from files or the client. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    // Kill switch: Medium is off unless explicitly enabled (LB-5).
    enabled: env.MEDIUM_ENABLED === 'true',
    provider: env.MEDIUM_PROVIDER === 'bedrock' ? 'bedrock' : 'mock',
    port: num(env.PORT, 8787),
    maxTokens: num(env.MEDIUM_MAX_TOKENS, 160),
    ratePerMinute: num(env.MEDIUM_RATE_PER_MIN, 6),
    burst: num(env.MEDIUM_BURST, 4),
    trustProxy: env.TRUST_PROXY === '1',
    allowedOrigin: env.ALLOWED_ORIGIN || null,
    timeoutMs: num(env.MEDIUM_TIMEOUT_MS, 20_000),
    bedrockModelId: env.BEDROCK_MODEL_ID ?? '',
    awsRegion: env.AWS_REGION,
    mockTtftMs: num(env.MOCK_TTFT_MS, 300),
  };
}
