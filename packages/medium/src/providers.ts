/** AI providers the bridge can use (decision 19). Shared so the web banner can name the active one. */
export const PROVIDER_IDS = ['mock', 'anthropic', 'openai', 'deepseek', 'gemini', 'bedrock'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  mock: 'offline mock (no AI)',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  gemini: 'Google Gemini',
  bedrock: 'Amazon Bedrock',
};

export const isProviderId = (v: unknown): v is ProviderId => typeof v === 'string' && (PROVIDER_IDS as readonly string[]).includes(v);
