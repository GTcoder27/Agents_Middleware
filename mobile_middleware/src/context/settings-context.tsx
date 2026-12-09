import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import {
  AvailableModel,
  CLOUD_PROVIDER_MAP,
  CLOUD_PROVIDERS,
  CloudProviderId,
  PROVIDER_LABELS,
  ProviderId,
} from '@/constants/providers';
import { getAppProcessorConfig } from '@/services/app-processors';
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
import {
  AppQueuesMap,
  clearAppQueueDb,
  createEmptyQueues,
  deleteQueuedMessage,
  insertQueuedMessage,
  loadAppQueues,
  QueuedMessage,
  updateQueuedMessageStatus,
} from '@/services/message-queue';

const ENDPOINT_STORAGE_KEY = '@middleware_ollama_endpoint';
const SELECTION_STORAGE_KEY = '@middleware_selected_llm';
const HOLD_QUEUE_STORAGE_KEY = '@middleware_hold_in_queue';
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

export interface QueuedProcessedResult {
  queueId: string;
  prompt: string;
  content: string;
  modelLabel: string;
  processedAt: number;
}

export interface ProcessQueueItemResult {
  ok: boolean;
  queueId: string;
  response?: LLMGatewayResponse;
  error?: string;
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
  isLLMConnected: boolean;
  holdInQueue: boolean;
  shouldQueueMessages: boolean;
  setHoldInQueue: (enabled: boolean) => Promise<void>;
  queuesByApp: AppQueuesMap;
  totalQueuedCount: number;
  processedResultsByApp: Record<string, QueuedProcessedResult[]>;
  saveEndpoint: (rawEndpoint: string) => Promise<SaveEndpointResult>;
  clearEndpoint: () => Promise<void>;
  refreshModels: (overrideEndpoint?: string) => Promise<SaveEndpointResult>;
  saveApiKeys: (nextKeys: ApiKeysMap) => Promise<void>;
  clearApiKey: (provider: CloudProviderId) => Promise<void>;
  selectProviderAndModel: (provider: ProviderId, model: string) => Promise<void>;
  executeLLMRequest: (params: ExecuteLLMParams) => Promise<LLMGatewayResponse>;
  enqueueMessage: (appId: string, prompt: string, history?: LLMMessage[]) => Promise<QueuedMessage>;
  processQueuedMessage: (
    appId: string,
    messageId: string,
    options?: { recordResult?: boolean }
  ) => Promise<ProcessQueueItemResult>;
  processAppQueue: (appId: string) => Promise<{ processed: number; failed: number }>;
  removeQueuedMessage: (appId: string, messageId: string) => Promise<void>;
  clearAppQueue: (appId: string) => Promise<void>;
  consumeProcessedResults: (appId: string) => QueuedProcessedResult[];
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
  const [holdInQueue, setHoldInQueueState] = useState(false);

  const [queuesByApp, setQueuesByApp] = useState<AppQueuesMap>(createEmptyQueues);
  const queuesRef = useRef<AppQueuesMap>(queuesByApp);
  const [processedResultsByApp, setProcessedResultsByApp] = useState<
    Record<string, QueuedProcessedResult[]>
  >({});
  const processedResultsRef = useRef<Record<string, QueuedProcessedResult[]>>({});

  const updateQueues = useCallback(
    (updater: (prev: AppQueuesMap) => AppQueuesMap): AppQueuesMap => {
      const next = updater(queuesRef.current);
      queuesRef.current = next;
      setQueuesByApp(next);
      return next;
    },
    []
  );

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

  const isOllamaActive =
    Boolean(endpoint.trim()) && connectionStatus === 'connected' && ollamaModels.length > 0;
  const isLLMConnected = configuredCloudProviders.length > 0 || isOllamaActive;
  const shouldQueueMessages = holdInQueue || !isLLMConnected;

  const setHoldInQueue = useCallback(async (enabled: boolean) => {
    setHoldInQueueState(enabled);
    try {
      await AsyncStorage.setItem(HOLD_QUEUE_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage write failures
    }
  }, []);

  const totalQueuedCount = useMemo(
    () => Object.values(queuesByApp).reduce((sum, list) => sum + list.length, 0),
    [queuesByApp]
  );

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

  // Hydrate persisted endpoint, API keys, active selection, and message queues on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [storedEndpoint, storedSelectionRaw, storedHoldQueue, storedQueues, ...keyEntries] =
          await Promise.all([
            AsyncStorage.getItem(ENDPOINT_STORAGE_KEY),
            AsyncStorage.getItem(SELECTION_STORAGE_KEY),
            AsyncStorage.getItem(HOLD_QUEUE_STORAGE_KEY),
            loadAppQueues(),
            ...CLOUD_PROVIDERS.map(async (p) => {
              const val = await readSecret(`${API_KEY_STORAGE_PREFIX}${p.id}`);
              return [p.id, val ?? ''] as const;
            }),
          ]);

        if (!mounted) return;

        setHoldInQueueState(storedHoldQueue === 'true');

        queuesRef.current = storedQueues;
        setQueuesByApp(storedQueues);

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

  const clearApiKey = useCallback(async (provider: CloudProviderId) => {
    await writeSecret(`${API_KEY_STORAGE_PREFIX}${provider}`, '');
    setApiKeys((prev) => ({ ...prev, [provider]: '' }));
  }, []);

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

  const enqueueMessage = useCallback(
    async (appId: string, prompt: string, history: LLMMessage[] = []): Promise<QueuedMessage> => {
      const item: QueuedMessage = {
        id: `q-${appId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        appId,
        prompt,
        history,
        createdAt: Date.now(),
        status: 'queued',
      };

      const next = updateQueues((prev) => ({
        ...prev,
        [appId]: [...(prev[appId] ?? []), item],
      }));
      await insertQueuedMessage(item, next);

      return item;
    },
    [updateQueues]
  );

  const processQueuedMessage = useCallback(
    async (
      appId: string,
      messageId: string,
      options?: { recordResult?: boolean }
    ): Promise<ProcessQueueItemResult> => {
      const target = (queuesRef.current[appId] ?? []).find((m) => m.id === messageId);
      if (!target) {
        return { ok: false, queueId: messageId, error: 'Queued message not found.' };
      }

      if (!isLLMConnected || !selectedProvider || !selectedModel) {
        const errText =
          'No LLM is connected. Connect Laptop Ollama or save an API key in Settings first.';
        const next = updateQueues((prev) => ({
          ...prev,
          [appId]: (prev[appId] ?? []).map((m) =>
            m.id === messageId ? { ...m, status: 'failed', error: errText } : m
          ),
        }));
        await updateQueuedMessageStatus(messageId, 'failed', errText, next);
        return { ok: false, queueId: messageId, error: errText };
      }

      const processingSnapshot = updateQueues((prev) => ({
        ...prev,
        [appId]: (prev[appId] ?? []).map((m) =>
          m.id === messageId ? { ...m, status: 'processing', error: undefined } : m
        ),
      }));
      await updateQueuedMessageStatus(messageId, 'processing', undefined, processingSnapshot);

      const processor = getAppProcessorConfig(appId);
      const activeModelObj = availableModels.find(
        (m) => m.provider === selectedProvider && m.model === selectedModel
      );

      try {
        const response = await executeLLMRequest({
          messages: [...target.history, { role: 'user', content: target.prompt }],
          systemPrompt: processor.getSystemPrompt?.(),
          tools: processor.tools,
          onToolCall: processor.onToolCall,
          temperature: processor.temperature,
        });

        // Remove processed message from the DB and in-memory queue
        const afterDelete = updateQueues((prev) => ({
          ...prev,
          [appId]: (prev[appId] ?? []).filter((m) => m.id !== messageId),
        }));
        await deleteQueuedMessage(messageId, afterDelete);

        if (options?.recordResult !== false) {
          const modelLabel = activeModelObj
            ? `${activeModelObj.providerLabel} · ${activeModelObj.label}`
            : response.model;

          const resultEntry: QueuedProcessedResult = {
            queueId: messageId,
            prompt: target.prompt,
            content: response.content,
            modelLabel,
            processedAt: Date.now(),
          };
          processedResultsRef.current = {
            ...processedResultsRef.current,
            [appId]: [...(processedResultsRef.current[appId] ?? []), resultEntry],
          };
          setProcessedResultsByApp(processedResultsRef.current);
        }

        return { ok: true, queueId: messageId, response };
      } catch (err) {
        const errText = err instanceof Error ? err.message : 'Failed to process queued message.';
        const failedSnapshot = updateQueues((prev) => ({
          ...prev,
          [appId]: (prev[appId] ?? []).map((m) =>
            m.id === messageId ? { ...m, status: 'failed', error: errText } : m
          ),
        }));
        await updateQueuedMessageStatus(messageId, 'failed', errText, failedSnapshot);
        return { ok: false, queueId: messageId, error: errText };
      }
    },
    [availableModels, executeLLMRequest, isLLMConnected, selectedModel, selectedProvider, updateQueues]
  );

  const processAppQueue = useCallback(
    async (appId: string): Promise<{ processed: number; failed: number }> => {
      const items = [...(queuesRef.current[appId] ?? [])];
      let processed = 0;
      let failed = 0;

      for (const item of items) {
        const res = await processQueuedMessage(appId, item.id);
        if (res.ok) {
          processed += 1;
        } else {
          failed += 1;
          // If offline/disconnected, stop iterating remaining items
          if (!isLLMConnected) break;
        }
      }

      return { processed, failed };
    },
    [isLLMConnected, processQueuedMessage]
  );

  const removeQueuedMessage = useCallback(
    async (appId: string, messageId: string) => {
      const next = updateQueues((prev) => ({
        ...prev,
        [appId]: (prev[appId] ?? []).filter((m) => m.id !== messageId),
      }));
      await deleteQueuedMessage(messageId, next);
    },
    [updateQueues]
  );

  const clearAppQueue = useCallback(
    async (appId: string) => {
      const next = updateQueues((prev) => ({
        ...prev,
        [appId]: [],
      }));
      await clearAppQueueDb(appId, next);
    },
    [updateQueues]
  );

  const consumeProcessedResults = useCallback((appId: string): QueuedProcessedResult[] => {
    const existing = processedResultsRef.current[appId] ?? [];
    if (existing.length > 0) {
      const next = { ...processedResultsRef.current };
      delete next[appId];
      processedResultsRef.current = next;
      setProcessedResultsByApp(next);
    }
    return existing;
  }, []);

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
        isLLMConnected,
        holdInQueue,
        shouldQueueMessages,
        setHoldInQueue,
        queuesByApp,
        totalQueuedCount,
        processedResultsByApp,
        saveEndpoint,
        clearEndpoint,
        refreshModels,
        saveApiKeys,
        clearApiKey,
        selectProviderAndModel,
        executeLLMRequest,
        enqueueMessage,
        processQueuedMessage,
        processAppQueue,
        removeQueuedMessage,
        clearAppQueue,
        consumeProcessedResults,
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
