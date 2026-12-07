import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

import {
  AvailableModel,
  CLOUD_PROVIDER_MAP,
  CLOUD_PROVIDERS,
  CloudProviderId,
  PROVIDER_LABELS,
  ProviderId,
} from '@/constants/providers';
import {
  fetchOllamaModels,
  formatModelSize,
  LLMGatewayResponse,
  LLMMessage,
  LLMToolDefinition,
  LLMToolExecutor,
  normalizeEndpoint,
  OllamaModel,
  sendLLMGatewayRequest,
} from '@/services/llm-gateway';

const ENDPOINT_STORAGE_KEY = '@middleware_ollama_endpoint';
const SELECTION_STORAGE_KEY = '@middleware_selected_llm';
const API_KEY_STORAGE_PREFIX = 'middleware_apikey_';

export type ConnectionStatus = 'idle' | 'checking' | 'connected' | 'error';

export type ApiKeysMap = Record<CloudProviderId, string>;

const EMPTY_API_KEYS: ApiKeysMap = {
  gemini: '',
  openai: '',
  claude: '',
  grok: '',
};

export interface SaveEndpointResult {
  ok: boolean;
  models: OllamaModel[];
  error?: string;
}

export interface ExecuteLLMParams {
  messages: LLMMessage[];
  systemPrompt?: string;
  tools?: LLMToolDefinition[];
  onToolCall?: LLMToolExecutor;
  temperature?: number;
  maxToolSteps?: number;
  signal?: AbortSignal;
  providerOverride?: ProviderId;
  modelOverride?: string;
}

async function readSecret(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function writeSecret(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined') {
        if (value) {
          window.localStorage.setItem(key, value);
        } else {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore web storage failures
    }
    return;
  }

  if (value) {
    await SecureStore.setItemAsync(key, value);
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}

interface SettingsContextValue {
  endpoint: string;
  ollamaModels: OllamaModel[];
  apiKeys: ApiKeysMap;
  availableModels: AvailableModel[];
  configuredCloudProviders: CloudProviderId[];
  selectedProvider: ProviderId | null;
  selectedModel: string;
  isLoadingModels: boolean;
  isHydrated: boolean;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  saveEndpoint: (rawEndpoint: string) => Promise<SaveEndpointResult>;
  clearEndpoint: () => Promise<void>;
  refreshModels: (overrideEndpoint?: string) => Promise<SaveEndpointResult>;
  saveApiKeys: (nextKeys: ApiKeysMap) => Promise<void>;
  clearApiKey: (provider: CloudProviderId) => Promise<void>;
  selectProviderAndModel: (provider: ProviderId, model: string) => Promise<void>;
  executeLLMRequest: (params: ExecuteLLMParams) => Promise<LLMGatewayResponse>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [endpoint, setEndpoint] = useState('');
  const [ollamaModels, setOllamaModels] = useState<OllamaModel[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeysMap>(EMPTY_API_KEYS);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId | null>(null);
  const [selectedModel, setSelectedModel] = useState('');
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const configuredCloudProviders = useMemo(
    () => CLOUD_PROVIDERS.filter((p) => apiKeys[p.id].trim().length > 0).map((p) => p.id),
    [apiKeys]
  );

  const availableModels = useMemo<AvailableModel[]>(() => {
    const list: AvailableModel[] = [];

    for (const m of ollamaModels) {
      const meta = [
        m.details?.parameter_size,
        m.details?.quantization_level,
        formatModelSize(m.size),
      ]
        .filter(Boolean)
        .join(' · ');
      list.push({
        provider: 'ollama',
        providerLabel: PROVIDER_LABELS.ollama,
        model: m.name,
        label: m.name,
        meta: meta || undefined,
      });
    }

    for (const providerId of configuredCloudProviders) {
      const config = CLOUD_PROVIDER_MAP[providerId];
      for (const m of config.models) {
        list.push({
          provider: providerId,
          providerLabel: config.name,
          model: m.id,
          label: m.label,
        });
      }
    }

    return list;
  }, [ollamaModels, configuredCloudProviders]);

  const persistSelection = useCallback(async (provider: ProviderId | null, model: string) => {
    try {
      if (provider && model) {
        await AsyncStorage.setItem(
          SELECTION_STORAGE_KEY,
          JSON.stringify({ provider, model })
        );
      } else {
        await AsyncStorage.removeItem(SELECTION_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const selectProviderAndModel = useCallback(
    async (provider: ProviderId, model: string) => {
      setSelectedProvider(provider);
      setSelectedModel(model);
      await persistSelection(provider, model);
    },
    [persistSelection]
  );

  const refreshModels = useCallback(
    async (overrideEndpoint?: string): Promise<SaveEndpointResult> => {
      const target = normalizeEndpoint(overrideEndpoint ?? endpoint);
      if (!target) {
        setOllamaModels([]);
        setConnectionStatus('idle');
        setConnectionError(null);
        return { ok: false, models: [], error: 'No endpoint configured.' };
      }

      setIsLoadingModels(true);
      setConnectionStatus('checking');
      setConnectionError(null);

      try {
        const fetched = await fetchOllamaModels(target);
        setOllamaModels(fetched);
        setConnectionStatus('connected');
        return { ok: true, models: fetched };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to connect to Ollama endpoint.';
        setConnectionStatus('error');
        setConnectionError(message);
        return { ok: false, models: [], error: message };
      } finally {
        setIsLoadingModels(false);
      }
    },
    [endpoint]
  );

  // Hydrate persisted endpoint, API keys, and active selection on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [storedEndpoint, storedSelectionRaw, ...keyEntries] = await Promise.all([
          AsyncStorage.getItem(ENDPOINT_STORAGE_KEY),
          AsyncStorage.getItem(SELECTION_STORAGE_KEY),
          ...CLOUD_PROVIDERS.map(async (p) => {
            const val = await readSecret(`${API_KEY_STORAGE_PREFIX}${p.id}`);
            return [p.id, val ?? ''] as const;
          }),
        ]);

        if (!mounted) return;

        const loadedKeys = keyEntries.reduce((acc, [id, val]) => {
          acc[id] = val;
          return acc;
        }, {} as ApiKeysMap);
        setApiKeys(loadedKeys);

        if (storedSelectionRaw) {
          try {
            const parsed = JSON.parse(storedSelectionRaw) as {
              provider?: ProviderId;
              model?: string;
            };
            if (parsed.provider && parsed.model) {
              setSelectedProvider(parsed.provider);
              setSelectedModel(parsed.model);
            }
          } catch {
            // Ignore malformed saved selection
          }
        }

        const normalized = normalizeEndpoint(storedEndpoint ?? '');
        setEndpoint(normalized);
        setIsHydrated(true);

        if (normalized) {
          await refreshModels(normalized);
        }
      } catch {
        if (mounted) {
          setIsHydrated(true);
        }
      }
    })();

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep selectedProvider / selectedModel valid as availableModels changes
  useEffect(() => {
    if (!isHydrated) return;
    if (availableModels.length === 0) {
      if (selectedProvider !== null || selectedModel !== '') {
        setSelectedProvider(null);
        setSelectedModel('');
      }
      return;
    }

    const stillValid =
      selectedProvider &&
      selectedModel &&
      availableModels.some(
        (m) => m.provider === selectedProvider && m.model === selectedModel
      );

    if (!stillValid) {
      const first = availableModels[0];
      setSelectedProvider(first.provider);
      setSelectedModel(first.model);
      void persistSelection(first.provider, first.model);
    }
  }, [availableModels, isHydrated, persistSelection, selectedModel, selectedProvider]);

  const saveEndpoint = useCallback(
    async (rawEndpoint: string): Promise<SaveEndpointResult> => {
      const normalized = normalizeEndpoint(rawEndpoint);
      setEndpoint(normalized);

      try {
        if (normalized) {
          await AsyncStorage.setItem(ENDPOINT_STORAGE_KEY, normalized);
        } else {
          await AsyncStorage.removeItem(ENDPOINT_STORAGE_KEY);
        }
      } catch {
        // Ignore storage write failures
      }

      if (!normalized) {
        setOllamaModels([]);
        setConnectionStatus('idle');
        setConnectionError(null);
        return { ok: false, models: [], error: 'Endpoint cleared.' };
      }

      return refreshModels(normalized);
    },
    [refreshModels]
  );

  const clearEndpoint = useCallback(async () => {
    setEndpoint('');
    setOllamaModels([]);
    setConnectionStatus('idle');
    setConnectionError(null);
    try {
      await AsyncStorage.removeItem(ENDPOINT_STORAGE_KEY);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const saveApiKeys = useCallback(async (nextKeys: ApiKeysMap) => {
    const normalized: ApiKeysMap = {
      gemini: nextKeys.gemini.trim(),
      openai: nextKeys.openai.trim(),
      claude: nextKeys.claude.trim(),
      grok: nextKeys.grok.trim(),
    };
    await Promise.all(
      CLOUD_PROVIDERS.map((p) =>
        writeSecret(`${API_KEY_STORAGE_PREFIX}${p.id}`, normalized[p.id])
      )
    );
    setApiKeys(normalized);
  }, []);

  const clearApiKey = useCallback(
    async (provider: CloudProviderId) => {
      await writeSecret(`${API_KEY_STORAGE_PREFIX}${provider}`, '');
      setApiKeys((prev) => ({ ...prev, [provider]: '' }));
    },
    []
  );

  const executeLLMRequest = useCallback(
    async (params: ExecuteLLMParams): Promise<LLMGatewayResponse> => {
      const provider = params.providerOverride ?? selectedProvider;
      const model = params.modelOverride ?? selectedModel;

      if (!provider || !model) {
        throw new Error(
          'No LLM provider configured. Add an Ollama endpoint or API key in Middleware Settings.'
        );
      }

      return sendLLMGatewayRequest({
        provider,
        model,
        messages: params.messages,
        systemPrompt: params.systemPrompt,
        tools: params.tools,
        onToolCall: params.onToolCall,
        temperature: params.temperature,
        maxToolSteps: params.maxToolSteps,
        signal: params.signal,
        credentials: {
          ollamaEndpoint: endpoint,
          apiKey: provider === 'ollama' ? undefined : apiKeys[provider],
        },
      });
    },
    [apiKeys, endpoint, selectedModel, selectedProvider]
  );

  return (
    <SettingsContext.Provider
      value={{
        endpoint,
        ollamaModels,
        apiKeys,
        availableModels,
        configuredCloudProviders,
        selectedProvider,
        selectedModel,
        isLoadingModels,
        isHydrated,
        connectionStatus,
        connectionError,
        saveEndpoint,
        clearEndpoint,
        refreshModels,
        saveApiKeys,
        clearApiKey,
        selectProviderAndModel,
        executeLLMRequest,
      }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return ctx;
}
