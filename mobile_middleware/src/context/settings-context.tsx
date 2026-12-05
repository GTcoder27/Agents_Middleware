import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

import { fetchOllamaModels, normalizeEndpoint, OllamaModel } from '@/services/ollama';

const ENDPOINT_STORAGE_KEY = '@ollama_ngrok_endpoint';
const MODEL_STORAGE_KEY = '@ollama_selected_model';

export type ConnectionStatus = 'idle' | 'checking' | 'connected' | 'error';

export interface SaveEndpointResult {
  ok: boolean;
  models: OllamaModel[];
  error?: string;
}

interface SettingsContextValue {
  endpoint: string;
  selectedModel: string;
  models: OllamaModel[];
  isLoadingModels: boolean;
  isHydrated: boolean;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  saveEndpoint: (rawEndpoint: string) => Promise<SaveEndpointResult>;
  clearEndpoint: () => Promise<void>;
  selectModel: (modelName: string) => Promise<void>;
  refreshModels: (overrideEndpoint?: string) => Promise<SaveEndpointResult>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [endpoint, setEndpoint] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const selectModel = useCallback(async (modelName: string) => {
    setSelectedModel(modelName);
    try {
      if (modelName) {
        await AsyncStorage.setItem(MODEL_STORAGE_KEY, modelName);
      } else {
        await AsyncStorage.removeItem(MODEL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage write failures; state is still updated in memory.
    }
  }, []);

  const refreshModels = useCallback(
    async (overrideEndpoint?: string): Promise<SaveEndpointResult> => {
      const target = normalizeEndpoint(overrideEndpoint ?? endpoint);
      if (!target) {
        setModels([]);
        setConnectionStatus('idle');
        setConnectionError(null);
        return { ok: false, models: [], error: 'No endpoint configured.' };
      }

      setIsLoadingModels(true);
      setConnectionStatus('checking');
      setConnectionError(null);

      try {
        const fetched = await fetchOllamaModels(target);
        setModels(fetched);
        setConnectionStatus('connected');

        if (fetched.length > 0) {
          setSelectedModel((prev) => {
            const exists = prev && fetched.some((m) => m.name === prev);
            const next = exists ? prev : fetched[0].name;
            if (next !== prev) {
              AsyncStorage.setItem(MODEL_STORAGE_KEY, next).catch(() => {});
            }
            return next;
          });
        }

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

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [storedEndpoint, storedModel] = await Promise.all([
          AsyncStorage.getItem(ENDPOINT_STORAGE_KEY),
          AsyncStorage.getItem(MODEL_STORAGE_KEY),
        ]);
        if (!mounted) {
          return;
        }
        const normalized = normalizeEndpoint(storedEndpoint ?? '');
        setEndpoint(normalized);
        if (storedModel) {
          setSelectedModel(storedModel);
        }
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
    // Run once on mount to hydrate persisted settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        // Ignore storage write failures.
      }

      if (!normalized) {
        setModels([]);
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
    setModels([]);
    setSelectedModel('');
    setConnectionStatus('idle');
    setConnectionError(null);
    try {
      await Promise.all([
        AsyncStorage.removeItem(ENDPOINT_STORAGE_KEY),
        AsyncStorage.removeItem(MODEL_STORAGE_KEY),
      ]);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  return (
    <SettingsContext.Provider
      value={{
        endpoint,
        selectedModel,
        models,
        isLoadingModels,
        isHydrated,
        connectionStatus,
        connectionError,
        saveEndpoint,
        clearEndpoint,
        selectModel,
        refreshModels,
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
