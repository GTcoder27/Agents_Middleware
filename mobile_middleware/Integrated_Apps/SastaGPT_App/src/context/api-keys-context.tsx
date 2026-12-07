import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { PROVIDER_MAP, PROVIDERS, ProviderConfig, ProviderId } from '@/constants/providers';

export type ApiKeysMap = Record<ProviderId, string>;

const EMPTY_KEYS: ApiKeysMap = {
  gemini: '',
  openai: '',
  claude: '',
  grok: '',
};

const STORAGE_KEY_PREFIX = 'sastagpt_apikey_';
const SELECTION_STORAGE_KEY = 'sastagpt_selection';

async function readStoredValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function writeStoredValue(key: string, value: string): Promise<void> {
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
      // Ignore storage errors on web
    }
    return;
  }

  if (value) {
    await SecureStore.setItemAsync(key, value);
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}

interface ApiKeysContextValue {
  apiKeys: ApiKeysMap;
  isLoaded: boolean;
  configuredProviders: ProviderConfig[];
  selectedProvider: ProviderId | null;
  selectedModel: string | null;
  saveApiKeys: (nextKeys: ApiKeysMap) => Promise<void>;
  clearApiKey: (provider: ProviderId) => Promise<void>;
  selectProviderAndModel: (provider: ProviderId, model?: string) => void;
}

const ApiKeysContext = createContext<ApiKeysContextValue | null>(null);

export function ApiKeysProvider({ children }: { children: React.ReactNode }) {
  const [apiKeys, setApiKeys] = useState<ApiKeysMap>(EMPTY_KEYS);
  const [isLoaded, setIsLoaded] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId | null>(null);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);

  const configuredProviders = useMemo(
    () => PROVIDERS.filter((p) => apiKeys[p.id].trim().length > 0),
    [apiKeys]
  );

  // Ensure selectedProvider and selectedModel stay valid relative to saved keys
  const reconcileSelection = useCallback(
    (keys: ApiKeysMap, preferredProvider?: ProviderId | null, preferredModel?: string | null) => {
      const available = PROVIDERS.filter((p) => keys[p.id].trim().length > 0);
      if (available.length === 0) {
        setSelectedProvider(null);
        setSelectedModel(null);
        return;
      }

      const activeProvider =
        preferredProvider && keys[preferredProvider].trim().length > 0
          ? PROVIDER_MAP[preferredProvider]
          : available[0];

      const validModel =
        preferredModel && activeProvider.models.some((m) => m.id === preferredModel)
          ? preferredModel
          : activeProvider.models[0].id;

      setSelectedProvider(activeProvider.id);
      setSelectedModel(validModel);
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const entries = await Promise.all(
          PROVIDERS.map(async (p) => {
            const val = await readStoredValue(`${STORAGE_KEY_PREFIX}${p.id}`);
            return [p.id, val ?? ''] as const;
          })
        );
        const loadedKeys = entries.reduce((acc, [id, val]) => {
          acc[id] = val;
          return acc;
        }, {} as ApiKeysMap);

        const savedSelectionRaw = await readStoredValue(SELECTION_STORAGE_KEY);
        let savedProvider: ProviderId | null = null;
        let savedModel: string | null = null;
        if (savedSelectionRaw) {
          try {
            const parsed = JSON.parse(savedSelectionRaw) as {
              provider?: ProviderId;
              model?: string;
            };
            savedProvider = parsed.provider ?? null;
            savedModel = parsed.model ?? null;
          } catch {
            // Ignore malformed saved selection
          }
        }

        if (mounted) {
          setApiKeys(loadedKeys);
          reconcileSelection(loadedKeys, savedProvider, savedModel);
        }
      } finally {
        if (mounted) {
          setIsLoaded(true);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [reconcileSelection]);

  const saveApiKeys = useCallback(
    async (nextKeys: ApiKeysMap) => {
      const normalized: ApiKeysMap = {
        gemini: nextKeys.gemini.trim(),
        openai: nextKeys.openai.trim(),
        claude: nextKeys.claude.trim(),
        grok: nextKeys.grok.trim(),
      };
      await Promise.all(
        PROVIDERS.map((p) => writeStoredValue(`${STORAGE_KEY_PREFIX}${p.id}`, normalized[p.id]))
      );
      setApiKeys(normalized);
      reconcileSelection(normalized, selectedProvider, selectedModel);
    },
    [reconcileSelection, selectedModel, selectedProvider]
  );

  const clearApiKey = useCallback(
    async (provider: ProviderId) => {
      await writeStoredValue(`${STORAGE_KEY_PREFIX}${provider}`, '');
      const nextKeys = { ...apiKeys, [provider]: '' };
      setApiKeys(nextKeys);
      reconcileSelection(nextKeys, selectedProvider, selectedModel);
    },
    [apiKeys, reconcileSelection, selectedModel, selectedProvider]
  );

  const selectProviderAndModel = useCallback((provider: ProviderId, model?: string) => {
    const config = PROVIDER_MAP[provider];
    const nextModel =
      model && config.models.some((m) => m.id === model) ? model : config.models[0].id;
    setSelectedProvider(provider);
    setSelectedModel(nextModel);
    void writeStoredValue(
      SELECTION_STORAGE_KEY,
      JSON.stringify({ provider, model: nextModel })
    );
  }, []);

  const value = useMemo(
    () => ({
      apiKeys,
      isLoaded,
      configuredProviders,
      selectedProvider,
      selectedModel,
      saveApiKeys,
      clearApiKey,
      selectProviderAndModel,
    }),
    [
      apiKeys,
      isLoaded,
      configuredProviders,
      selectedProvider,
      selectedModel,
      saveApiKeys,
      clearApiKey,
      selectProviderAndModel,
    ]
  );

  return <ApiKeysContext.Provider value={value}>{children}</ApiKeysContext.Provider>;
}

export function useApiKeys() {
  const ctx = useContext(ApiKeysContext);
  if (!ctx) {
    throw new Error('useApiKeys must be used inside ApiKeysProvider');
  }
  return ctx;
}
