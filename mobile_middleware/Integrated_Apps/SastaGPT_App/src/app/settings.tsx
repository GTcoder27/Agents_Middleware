import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PROVIDERS, ProviderId } from '@/constants/providers';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { ApiKeysMap, useApiKeys } from '@/context/api-keys-context';
import { useTheme } from '@/hooks/use-theme';

export default function SettingsScreen() {
  const theme = useTheme();
  const { apiKeys, saveApiKeys, clearApiKey, configuredProviders } = useApiKeys();

  const [draftKeys, setDraftKeys] = useState<ApiKeysMap>(apiKeys);
  const [revealed, setRevealed] = useState<Record<ProviderId, boolean>>({
    gemini: false,
    openai: false,
    claude: false,
    grok: false,
  });
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    setDraftKeys(apiKeys);
  }, [apiKeys]);

  const hasChanges = PROVIDERS.some(
    (p) => draftKeys[p.id].trim() !== apiKeys[p.id].trim()
  );

  const handleSave = async () => {
    setSaving(true);
    setSavedFeedback(false);
    try {
      await saveApiKeys(draftKeys);
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleClearProvider = async (providerId: ProviderId) => {
    setDraftKeys((prev) => ({ ...prev, [providerId]: '' }));
    await clearApiKey(providerId);
  };

  const toggleReveal = (providerId: ProviderId) => {
    setRevealed((prev) => ({ ...prev, [providerId]: !prev[providerId] }));
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled">
            <View style={styles.header}>
              <ThemedText type="subtitle">API Settings</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Add API keys for the providers you want to chat with on the Home tab.{' '}
                {configuredProviders.length > 0
                  ? `${configuredProviders.length} provider${
                      configuredProviders.length > 1 ? 's' : ''
                    } configured.`
                  : 'No keys configured yet.'}
              </ThemedText>
            </View>

            <View style={styles.cardList}>
              {PROVIDERS.map((provider) => {
                const isSaved = apiKeys[provider.id].trim().length > 0;
                const isRevealed = revealed[provider.id];

                return (
                  <ThemedView
                    key={provider.id}
                    type="backgroundElement"
                    style={styles.card}>
                    <View style={styles.cardHeader}>
                      <View style={styles.providerTitleRow}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: provider.accentColor },
                          ]}
                        />
                        <ThemedText type="default" style={styles.providerName}>
                          {provider.name}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary">
                          ({provider.company})
                        </ThemedText>
                      </View>

                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: isSaved
                              ? 'rgba(16, 163, 127, 0.16)'
                              : theme.backgroundSelected,
                          },
                        ]}>
                        <ThemedText
                          type="small"
                          style={[
                            styles.statusText,
                            { color: isSaved ? '#10A37F' : theme.textSecondary },
                          ]}>
                          {isSaved ? 'Saved' : 'Not set'}
                        </ThemedText>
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
                        value={draftKeys[provider.id]}
                        onChangeText={(text) =>
                          setDraftKeys((prev) => ({ ...prev, [provider.id]: text }))
                        }
                        placeholder={`Enter ${provider.name} API key (${provider.keyPlaceholder})`}
                        placeholderTextColor={theme.textSecondary}
                        secureTextEntry={!isRevealed}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={[styles.input, { color: theme.text }]}
                      />
                      <Pressable
                        onPress={() => toggleReveal(provider.id)}
                        hitSlop={8}
                        style={styles.inputAction}>
                        <ThemedText type="small" themeColor="textSecondary">
                          {isRevealed ? 'Hide' : 'Show'}
                        </ThemedText>
                      </Pressable>
                    </View>

                    <View style={styles.cardFooter}>
                      <ThemedText type="small" themeColor="textSecondary">
                        {provider.models.length} models available
                      </ThemedText>
                      {isSaved || draftKeys[provider.id].length > 0 ? (
                        <Pressable
                          onPress={() => handleClearProvider(provider.id)}
                          hitSlop={8}>
                          <ThemedText type="small" style={styles.clearText}>
                            Clear
                          </ThemedText>
                        </Pressable>
                      ) : null}
                    </View>
                  </ThemedView>
                );
              })}
            </View>

            <Pressable
              onPress={handleSave}
              disabled={saving}
              style={({ pressed }) => [
                styles.saveButton,
                {
                  backgroundColor: savedFeedback
                    ? '#10A37F'
                    : hasChanges
                    ? '#2563EB'
                    : theme.backgroundSelected,
                  opacity: pressed || saving ? 0.8 : 1,
                },
              ]}>
              <ThemedText
                type="smallBold"
                style={{
                  color: savedFeedback || hasChanges ? '#FFFFFF' : theme.text,
                }}>
                {saving
                  ? 'Saving...'
                  : savedFeedback
                  ? 'API Keys Saved!'
                  : 'Save API Keys'}
              </ThemedText>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.four,
    paddingTop: Platform.OS === 'web' ? 84 : Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.four,
  },
  header: {
    gap: Spacing.one,
  },
  cardList: {
    gap: Spacing.three,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  providerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  providerName: {
    fontWeight: '700',
  },
  statusBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Spacing.two,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  input: {
    flex: 1,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: 14,
  },
  inputAction: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  clearText: {
    color: '#EF4444',
    fontWeight: '600',
  },
  saveButton: {
    paddingVertical: 14,
    borderRadius: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
