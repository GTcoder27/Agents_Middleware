export type CloudProviderId = 'gemini' | 'openai' | 'claude' | 'grok';
export type ProviderId = 'ollama' | CloudProviderId;

export interface ModelOption {
  id: string;
  label: string;
}

export interface ProviderConfig {
  id: CloudProviderId;
  name: string;
  company: string;
  keyPlaceholder: string;
  accentColor: string;
  models: ModelOption[];
}

export interface AvailableModel {
  provider: ProviderId;
  providerLabel: string;
  model: string;
  label: string;
  meta?: string;
}

export const CLOUD_PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    company: 'Google',
    keyPlaceholder: 'AIza...',
    accentColor: '#4285F4',
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    company: 'OpenAI',
    keyPlaceholder: 'sk-...',
    accentColor: '#10A37F',
    models: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'o3-mini', label: 'o3-mini' },
    ],
  },
  {
    id: 'claude',
    name: 'Claude',
    company: 'Anthropic',
    keyPlaceholder: 'sk-ant-...',
    accentColor: '#D97757',
    models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
    ],
  },
  {
    id: 'grok',
    name: 'Grok',
    company: 'xAI',
    keyPlaceholder: 'xai-...',
    accentColor: '#1DA1F2',
    models: [
      { id: 'grok-3', label: 'Grok 3' },
      { id: 'grok-3-mini', label: 'Grok 3 Mini' },
      { id: 'grok-2-latest', label: 'Grok 2' },
    ],
  },
];

export const CLOUD_PROVIDER_MAP: Record<CloudProviderId, ProviderConfig> = CLOUD_PROVIDERS.reduce(
  (acc, provider) => {
    acc[provider.id] = provider;
    return acc;
  },
  {} as Record<CloudProviderId, ProviderConfig>
);

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  ollama: 'Laptop Ollama',
  gemini: 'Gemini',
  openai: 'OpenAI',
  claude: 'Claude',
  grok: 'Grok',
};
