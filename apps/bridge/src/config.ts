import { isProviderId, type ProviderId } from '@ghostline/medium';
import { PROVIDERS } from './providers/catalog.ts';

export interface BridgeConfig {
  enabled: boolean;
  provider: ProviderId;
  /** Model name for the provider (MEDIUM_MODEL; BEDROCK_MODEL_ID also accepted for Bedrock). */
  model: string;
  /** API key read from the provider's standard variable, e.g. ANTHROPIC_API_KEY. Never logged. */
  apiKey: string;
  /** Optional API base URL override (MEDIUM_BASE_URL), e.g. a proxy or a regional endpoint. */
  baseUrl: string;
  anthropicVersion: string;
  port: number;
  maxTokens: number;
  ratePerMinute: number;
  burst: number;
  /**
   * Number of trusted reverse proxies in front of the bridge (TRUST_PROXY). 0: use the socket
   * address. N: use the N-th X-Forwarded-For entry from the right, the one the outermost trusted
   * proxy wrote; entries further left can be set by the client and are ignored.
   */
  trustProxyHops: number;
  /**
   * Header that the hosting platform sets to the client address (CLIENT_IP_HEADER), for
   * example `do-connecting-ip` on DigitalOcean App Platform. Takes precedence over TRUST_PROXY.
   * Only set it when the platform overwrites the header, so clients cannot choose it.
   */
  clientIpHeader: string;
  allowedOrigin: string | null;
  timeoutMs: number;
  awsRegion: string | undefined;
  mockTtftMs: number;
  /** Experiment (MEDIUM_REPAIR_HYBRID=true): merge model repair words into the rule repair. Default off. */
  repairHybrid?: boolean;
  phoneEnabled: boolean;
  twilioAuthToken: string;
  publicHost: string;
  phoneMode: 'assistant' | 'attendant';
  phoneOrgProfile: string;
  phoneAllowUnsigned: boolean;
  phoneStreamSecret: string;
  phoneMaxCalls: number;
}

/** Keep custom inference endpoints distinct from the vendor whose wire format they use. */
export function usesCustomEndpoint(c: BridgeConfig): boolean {
  const standard = PROVIDERS[c.provider].baseUrl;
  return !!standard && c.baseUrl.replace(/\/+$/, '') !== standard.replace(/\/+$/, '');
}

/** Read server-side settings after main.ts loads optional defaults from apps/bridge/.env. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
  const p = (env.MEDIUM_PROVIDER ?? 'mock').trim().toLowerCase();
  if (!isProviderId(p)) throw new Error(`MEDIUM_PROVIDER=${p} is not one of mock, anthropic, openai, deepseek, gemini, bedrock`);
  const provider: ProviderId = p;
  const keyEnv = PROVIDERS[provider].keyEnv;
  return {
    // Kill switch: Medium is off unless explicitly enabled (LB-5).
    enabled: env.MEDIUM_ENABLED === 'true',
    provider,
    model: env.MEDIUM_MODEL || (provider === 'bedrock' ? (env.BEDROCK_MODEL_ID ?? '') : ''),
    apiKey: keyEnv ? (env[keyEnv] ?? '').trim() : '',
    baseUrl: env.MEDIUM_BASE_URL || PROVIDERS[provider].baseUrl || '',
    anthropicVersion: env.ANTHROPIC_VERSION ?? '',
    port: num(env.PORT, 8787),
    maxTokens: num(env.MEDIUM_MAX_TOKENS, 160),
    ratePerMinute: num(env.MEDIUM_RATE_PER_MIN, 6),
    burst: num(env.MEDIUM_BURST, 4),
    trustProxyHops: Math.max(0, Math.floor(num(env.TRUST_PROXY, 0))),
    clientIpHeader: (env.CLIENT_IP_HEADER ?? '').trim().toLowerCase(),
    allowedOrigin: env.ALLOWED_ORIGIN || null,
    timeoutMs: num(env.MEDIUM_TIMEOUT_MS, 20_000),
    awsRegion: env.AWS_REGION,
    mockTtftMs: num(env.MOCK_TTFT_MS, 300),
    repairHybrid: env.MEDIUM_REPAIR_HYBRID === 'true',
    // Phone bridge (brief 07). Separate kill switch; MEDIUM_ENABLED must also be true.
    phoneEnabled: env.PHONE_ENABLED === 'true',
    twilioAuthToken: env.TWILIO_AUTH_TOKEN ?? '',
    publicHost: env.PUBLIC_HOST ?? '',
    phoneMode: env.PHONE_MODE === 'attendant' ? 'attendant' : 'assistant',
    phoneOrgProfile: (env.PHONE_ORG_PROFILE ?? '').slice(0, 1500),
    phoneAllowUnsigned: env.PHONE_ALLOW_UNSIGNED === '1',
    phoneStreamSecret: env.PHONE_STREAM_SECRET || env.TWILIO_AUTH_TOKEN || '',
    phoneMaxCalls: num(env.PHONE_MAX_CALLS, 2),
  };
}
