import { Href, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { INTEGRATED_APPS } from '@/constants/apps';
import { CLOUD_PROVIDERS, CloudProviderId } from '@/constants/providers';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { ApiKeysMap, useSettings } from '@/context/settings-context';
import { useTheme } from '@/hooks/use-theme';

export default function SettingsScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    endpoint,
    apiKeys,
    availableModels,
    selectedProvider,
    selectedModel,
    isLoadingModels,
    connectionStatus,
    connectionError,
    holdInQueue,
    setHoldInQueue,
    queuesByApp,
    totalQueuedCount,
    saveEndpoint,
    clearEndpoint,
    saveApiKeys,
    clearApiKey,
    selectProviderAndModel,
    refreshModels,
  } = useSettings();

  const [inputUrl, setInputUrl] = useState(endpoint);
  const [draftKeys, setDraftKeys] = useState<ApiKeysMap>(apiKeys);
  const [revealedKeys, setRevealedKeys] = useState<Record<CloudProviderId, boolean>>({
    gemini: false,
    openai: false,
    claude: false,
    grok: false,
  });
  const [ollamaFeedback, setOllamaFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [keysFeedback, setKeysFeedback] = useState<string | null>(null);
  const [isSavingKeys, setIsSavingKeys] = useState(false);

  useEffect(() => {
    setInputUrl(endpoint);
  }, [endpoint]);

  useEffect(() => {
    setDraftKeys(apiKeys);
  }, [apiKeys]);

  const handleSaveEndpoint = async () => {
    setOllamaFeedback(null);
    const trimmed = inputUrl.trim();
    if (!trimmed) {
      await clearEndpoint();
      setOllamaFeedback({ type: 'success', text: 'Endpoint cleared.' });
      return;
    }

    const result = await saveEndpoint(trimmed);
    if (result.ok) {
      setOllamaFeedback({
        type: 'success',
        text: `Connected! Found ${result.models.length} Ollama model${
          result.models.length === 1 ? '' : 's'
        }.`,
      });
    } else {
      setOllamaFeedback({
        type: 'error',
        text: result.error ?? 'Saved endpoint, but could not reach Ollama.',
      });
    }
  };

  const handleClearEndpoint = async () => {
    setInputUrl('');
    setOllamaFeedback(null);
    await clearEndpoint();
  };

  const handleSaveApiKeys = async () => {
    setIsSavingKeys(true);
    setKeysFeedback(null);
    try {
      await saveApiKeys(draftKeys);
      setKeysFeedback('Cloud API keys saved securely for all integrated apps.');
    } finally {
      setIsSavingKeys(false);
    }
  };

  const handleClearProviderKey = async (providerId: CloudProviderId) => {
    setDraftKeys((prev) => ({ ...prev, [providerId]: '' }));
    await clearApiKey(providerId);
  };

  const statusMeta = {
    idle: { color: theme.textSecondary, label: 'Ollama not configured' },
    checking: { color: '#eab308', label: 'Connecting to Ollama...' },
    connected: { color: '#22c55e', label: 'Connected to Laptop Ollama' },
    error: { color: '#ef4444', label: 'Ollama connection failed' },
  }[connectionStatus];

  const topPadding = Platform.OS === 'web' ? Spacing.six : safeAreaInsets.top + Spacing.three;
  const bottomPadding =
    Platform.OS === 'web' ? Spacing.four : safeAreaInsets.bottom + BottomTabInset + Spacing.four;

  return (
    <ThemedView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: topPadding, paddingBottom: bottomPadding },
          ]}
          keyboardShouldPersistTaps="handled">
          <View style={styles.innerColumn}>
            <View style={styles.header}>
              <ThemedText type="subtitle">LLM Gateway Settings</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Configure your LLM providers once here. All integrated apps route their requests
                through this middleware.
              </ThemedText>
            </View>

            {/* Message Queue Card */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <Pressable
                onPress={() => router.push('/message-queue' as Href)}
                style={({ pressed }) => [styles.queueHeaderPress, pressed && styles.pressed]}>
                <View style={styles.sectionHeader}>
                  <View style={styles.statusRow}>
                    <SymbolView
                      name={{ ios: 'tray.full.fill', android: 'inbox', web: 'inbox' }}
                      tintColor="#3c87f7"
                      size={18}
                    />
                    <ThemedText type="smallBold">Message Queue</ThemedText>
                  </View>
                  <View style={styles.queueRightRow}>
                    <View
                      style={[
                        styles.queueBadge,
                        {
                          backgroundColor:
                            totalQueuedCount > 0 ? '#3c87f7' : theme.backgroundSelected,
                        },
                      ]}>
                      <ThemedText
                        type="code"
                        style={{
                          color: totalQueuedCount > 0 ? '#ffffff' : theme.textSecondary,
                          fontSize: 11,
                        }}>
                        {totalQueuedCount} queued
                      </ThemedText>
                    </View>
                    <SymbolView
                      name={{
                        ios: 'chevron.right',
                        android: 'chevron_right',
                        web: 'chevron_right',
                      }}
                      tintColor={theme.textSecondary}
                      size={16}
                    />
                  </View>
                </View>

                <ThemedText type="small" themeColor="textSecondary">
                  Process offline or held messages per integrated app.
                </ThemedText>

                <View style={styles.queueAppPills}>
                  {INTEGRATED_APPS.map((app) => {
                    const count = (queuesByApp[app.id] ?? []).length;
                    return (
                      <View
                        key={app.id}
                        style={[
                          styles.queueAppPill,
                          {
                            backgroundColor: theme.background,
                            borderColor: theme.backgroundSelected,
                          },
                        ]}>
                        <View style={[styles.providerDot, { backgroundColor: app.iconBgColor }]} />
                        <ThemedText type="code">
                          {app.name}: {count}
                        </ThemedText>
                      </View>
                    );
                  })}
                </View>
              </Pressable>

              <View
                style={[
                  styles.holdToggleRow,
                  { borderTopColor: theme.backgroundSelected },
                ]}>
                <View style={styles.holdToggleText}>
                  <ThemedText type="smallBold">Hold Messages in Queue</ThemedText>
                  <ThemedText type="code" themeColor="textSecondary">
                    Queue new messages even when an LLM is online
                  </ThemedText>
                </View>
                <Switch
                  value={holdInQueue}
                  onValueChange={(val) => void setHoldInQueue(val)}
                  trackColor={{ false: theme.backgroundSelected, true: '#3c87f7' }}
                />
              </View>
            </ThemedView>

            {/* Laptop Ollama Section */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <View style={styles.statusRow}>
                <View style={[styles.statusDot, { backgroundColor: statusMeta.color }]} />
                <ThemedText type="smallBold">{statusMeta.label}</ThemedText>
              </View>

              <ThemedText type="small" themeColor="textSecondary">
                Laptop Ollama Ngrok Endpoint URL
              </ThemedText>

              {connectionError && (
                <ThemedText type="small" style={styles.errorText}>
                  {connectionError}
                </ThemedText>
              )}

              <View
                style={[
                  styles.inputWrapper,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.backgroundSelected,
                  },
                ]}>
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  value={inputUrl}
                  onChangeText={setInputUrl}
                  placeholder="https://your-tunnel.ngrok-free.app"
                  placeholderTextColor={theme.textSecondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  returnKeyType="done"
                  onSubmitEditing={handleSaveEndpoint}
                />
                {inputUrl.length > 0 && (
                  <Pressable onPress={() => setInputUrl('')} hitSlop={8}>
                    <SymbolView
                      name={{ ios: 'xmark.circle.fill', android: 'close', web: 'close' }}
                      tintColor={theme.textSecondary}
                      size={18}
                    />
                  </Pressable>
                )}
              </View>

              {ollamaFeedback && (
                <ThemedText
                  type="small"
                  style={
                    ollamaFeedback.type === 'success' ? styles.successText : styles.errorText
                  }>
                  {ollamaFeedback.text}
                </ThemedText>
              )}

              <View style={styles.buttonRow}>
                <Pressable
                  onPress={handleSaveEndpoint}
                  disabled={isLoadingModels}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && styles.pressed,
                    isLoadingModels && styles.disabled,
                  ]}>
                  {isLoadingModels ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <ThemedText type="smallBold" style={styles.primaryButtonText}>
                      Save &amp; Test Ollama
                    </ThemedText>
                  )}
                </Pressable>

                {endpoint.length > 0 && (
                  <Pressable
                    onPress={handleClearEndpoint}
                    disabled={isLoadingModels}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      { borderColor: theme.backgroundSelected },
                      pressed && styles.pressed,
                    ]}>
                    <ThemedText type="smallBold" themeColor="textSecondary">
                      Clear
                    </ThemedText>
                  </Pressable>
                )}
              </View>
            </ThemedView>

            {/* Cloud Providers API Keys Card */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">Cloud LLM API Keys</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Stored securely on your device and shared across all integrated apps.
              </ThemedText>

              <View style={styles.providerList}>
                {CLOUD_PROVIDERS.map((provider) => {
                  const hasSavedKey = apiKeys[provider.id].trim().length > 0;
                  const isRevealed = revealedKeys[provider.id];

                  return (
                    <View key={provider.id} style={styles.providerBlock}>
                      <View style={styles.providerHeader}>
                        <View style={styles.providerTitleRow}>
                          <View
                            style={[
                              styles.providerDot,
                              { backgroundColor: provider.accentColor },
                            ]}
                          />
                          <ThemedText type="smallBold">
                            {provider.name} ({provider.company})
                          </ThemedText>
                        </View>
                        <View style={styles.providerActions}>
                          <Pressable
                            onPress={() =>
                              setRevealedKeys((prev) => ({
                                ...prev,
                                [provider.id]: !prev[provider.id],
                              }))
                            }>
                            <ThemedText type="linkPrimary">
                              {isRevealed ? 'Hide' : 'Show'}
                            </ThemedText>
                          </Pressable>
                          {hasSavedKey && (
                            <Pressable onPress={() => handleClearProviderKey(provider.id)}>
                              <ThemedText type="small" style={styles.errorText}>
                                Remove
                              </ThemedText>
                            </Pressable>
                          )}
                        </View>
                      </View>

                      <View
                        style={[
                          styles.inputWrapper,
                          {
                            backgroundColor: theme.background,
                            borderColor: theme.backgroundSelected,
                          },
                        ]}>
                        <TextInput
                          style={[styles.input, { color: theme.text }]}
                          value={draftKeys[provider.id]}
                          onChangeText={(text) =>
                            setDraftKeys((prev) => ({ ...prev, [provider.id]: text }))
                          }
                          placeholder={provider.keyPlaceholder}
                          placeholderTextColor={theme.textSecondary}
                          secureTextEntry={!isRevealed}
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>

              {keysFeedback && (
                <ThemedText type="small" style={styles.successText}>
                  {keysFeedback}
                </ThemedText>
              )}

              <Pressable
                onPress={handleSaveApiKeys}
                disabled={isSavingKeys}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.pressed,
                  isSavingKeys && styles.disabled,
                ]}>
                {isSavingKeys ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <ThemedText type="smallBold" style={styles.primaryButtonText}>
                    Save Cloud API Keys
                  </ThemedText>
                )}
              </Pressable>
            </ThemedView>

            {/* Available Models across All Providers */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <View style={styles.sectionHeader}>
                <ThemedText type="smallBold">
                  Active Default Model{' '}
                  {availableModels.length > 0 ? `(${availableModels.length})` : ''}
                </ThemedText>
                {endpoint.length > 0 && (
                  <Pressable
                    onPress={() => refreshModels()}
                    disabled={isLoadingModels}
                    style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}>
                    <ThemedText type="linkPrimary">
                      {isLoadingModels ? 'Refreshing...' : 'Refresh Ollama'}
                    </ThemedText>
                  </Pressable>
                )}
              </View>

              {availableModels.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Configure an Ollama endpoint or save at least one cloud API key above to unlock
                  models.
                </ThemedText>
              ) : (
                <View style={styles.modelList}>
                  {availableModels.map((item) => {
                    const isSelected =
                      item.provider === selectedProvider && item.model === selectedModel;
                    return (
                      <Pressable
                        key={`${item.provider}:${item.model}`}
                        onPress={() => selectProviderAndModel(item.provider, item.model)}
                        style={({ pressed }) => [
                          styles.modelItem,
                          {
                            backgroundColor: isSelected
                              ? theme.backgroundSelected
                              : theme.background,
                            borderColor: isSelected ? '#3c87f7' : theme.backgroundSelected,
                          },
                          pressed && styles.pressed,
                        ]}>
                        <View style={styles.modelInfo}>
                          <ThemedText type="smallBold">{item.label}</ThemedText>
                          <ThemedText type="code" themeColor="textSecondary">
                            {item.providerLabel}
                            {item.meta ? ` · ${item.meta}` : ''}
                          </ThemedText>
                        </View>
                        {isSelected && (
                          <SymbolView
                            name={{
                              ios: 'checkmark.circle.fill',
                              android: 'check_circle',
                              web: 'check_circle',
                            }}
                            tintColor="#3c87f7"
                            size={20}
                          />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ThemedView>

            {/* Laptop Setup Tips */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">Laptop Ollama Commands</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Run Ollama and expose port 11434 with ngrok on your laptop:
              </ThemedText>
              <View style={[styles.codeBlock, { backgroundColor: theme.background }]}>
                <ThemedText type="code" selectable>
                  ollama serve{'\n'}
                  ngrok http 11434 --host-header=&quot;localhost:11434&quot;
                </ThemedText>
              </View>
            </ThemedView>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  header: {
    gap: Spacing.one,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Platform.OS === 'ios' ? Spacing.two + 4 : Spacing.one,
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    fontSize: 15,
    minHeight: 36,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  primaryButton: {
    flex: 1,
    backgroundColor: '#3c87f7',
    paddingVertical: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  primaryButtonText: {
    color: '#ffffff',
  },
  secondaryButton: {
    borderWidth: 1,
    paddingVertical: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  providerList: {
    gap: Spacing.three,
    marginVertical: Spacing.one,
  },
  providerBlock: {
    gap: Spacing.one + 2,
  },
  providerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  providerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  providerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  providerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  refreshBtn: {
    paddingVertical: Spacing.half,
  },
  modelList: {
    gap: Spacing.two,
  },
  modelItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.two + 4,
    borderRadius: Spacing.two,
    borderWidth: 1,
  },
  modelInfo: {
    flex: 1,
    gap: 2,
    paddingRight: Spacing.two,
  },
  codeBlock: {
    padding: Spacing.two + 4,
    borderRadius: Spacing.two,
  },
  successText: {
    color: '#22c55e',
  },
  errorText: {
    color: '#ef4444',
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.6,
  },
  queueRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  queueBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: 999,
  },
  queueAppPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  queueAppPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  queueHeaderPress: {
    gap: Spacing.two,
  },
  holdToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  holdToggleText: {
    flex: 1,
    gap: 2,
  },
});
