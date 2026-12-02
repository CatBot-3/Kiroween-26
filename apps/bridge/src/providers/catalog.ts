import { PROVIDER_LABELS, type ProviderId } from '@ghostline/medium';

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  /** Wire format the adapter speaks. */
  kind: 'mock' | 'bedrock' | 'anthropic' | 'openai-compat';
  /** Environment variable holding the API key (none for mock and bedrock). */
  keyEnv?: string;
  /** Default API base URL (override with MEDIUM_BASE_URL). */
  baseUrl?: string;
  /** Name of the output-token limit field in the request body. */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  /** Extra request body fields, e.g. to keep reasoning short for a fast first token. */
  extraBody?: Record<string, unknown>;
  /** Where to create a key and find model names. */
  keyUrl?: string;
  modelsUrl?: string;
}

/**
 * Endpoints checked against each provider's docs on 2026-12-02:
 * - DeepSeek: api-docs.deepseek.com (OpenAI format, base https://api.deepseek.com; thinking is on by default)
 * - Gemini: aistudio.google.com/docs/openai (OpenAI compatibility, base .../v1beta/openai/)
 * - OpenAI: developers.openai.com chat completions (max_completion_tokens replaces max_tokens)
 * - Anthropic: platform.claude.com streaming docs (Messages API, content_block_delta / text_delta)
 */
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  mock: { id: 'mock', label: PROVIDER_LABELS.mock, kind: 'mock' },
  bedrock: {
    id: 'bedrock',
    label: PROVIDER_LABELS.bedrock,
    kind: 'bedrock',
    modelsUrl: 'https://docs.aws.amazon.com/bedrock/latest/userguide/models-supported.html',
  },
  anthropic: {
    id: 'anthropic',
    label: PROVIDER_LABELS.anthropic,
    kind: 'anthropic',
    keyEnv: 'ANTHROPIC_API_KEY',
    baseUrl: 'https://api.anthropic.com',
    keyUrl: 'https://platform.claude.com/settings/keys',
    modelsUrl: 'https://platform.claude.com/docs/en/about-claude/models/overview',
  },
  openai: {
    id: 'openai',
    label: PROVIDER_LABELS.openai,
    kind: 'openai-compat',
    keyEnv: 'OPENAI_API_KEY',
    baseUrl: 'https://api.openai.com/v1',
    maxTokensField: 'max_completion_tokens',
    keyUrl: 'https://platform.openai.com/api-keys',
    modelsUrl: 'https://platform.openai.com/docs/models',
  },
  deepseek: {
    id: 'deepseek',
    label: PROVIDER_LABELS.deepseek,
    kind: 'openai-compat',
    keyEnv: 'DEEPSEEK_API_KEY',
    baseUrl: 'https://api.deepseek.com',
    maxTokensField: 'max_tokens',
    // Thinking mode is on by default and would delay the first visible token (LB-2).
    extraBody: { thinking: { type: 'disabled' } },
    keyUrl: 'https://platform.deepseek.com/api_keys',
    modelsUrl: 'https://api-docs.deepseek.com/quick_start/pricing',
  },
  gemini: {
    id: 'gemini',
    label: PROVIDER_LABELS.gemini,
    kind: 'openai-compat',
    keyEnv: 'GEMINI_API_KEY',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    maxTokensField: 'max_tokens',
    // Reasoning cannot be switched off on current Gemini models; keep it at the lowest level.
    extraBody: { reasoning_effort: 'low' },
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://ai.google.dev/gemini-api/docs/models',
  },
};
