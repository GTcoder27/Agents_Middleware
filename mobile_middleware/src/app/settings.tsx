import { SymbolView } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useSettings } from '@/context/settings-context';
import { useTheme } from '@/hooks/use-theme';
import { formatModelSize } from '@/services/ollama';

export default function SettingsScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    endpoint,
    selectedModel,
    models,
    isLoadingModels,
    connectionStatus,
    connectionError,
    saveEndpoint,
    clearEndpoint,
    selectModel,
    refreshModels,
  } = useSettings();

  const [inputUrl, setInputUrl] = useState(endpoint);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setInputUrl(endpoint);
  }, [endpoint]);

  const handleSave = async () => {
    setFeedback(null);
    const trimmed = inputUrl.trim();
    if (!trimmed) {
      await clearEndpoint();
      setFeedback({ type: 'success', text: 'Endpoint cleared.' });
      return;
    }

    const result = await saveEndpoint(trimmed);
    if (result.ok) {
      setFeedback({
        type: 'success',
        text: `Connected! Found ${result.models.length} model${result.models.length === 1 ? '' : 's'}.`,
      });
    } else {
      setFeedback({
        type: 'error',
        text: result.error ?? 'Saved endpoint, but could not reach Ollama.',
      });
    }
  };

  const handleClear = async () => {
    setInputUrl('');
    setFeedback(null);
    await clearEndpoint();
  };

  const statusMeta = {
    idle: { color: theme.textSecondary, label: 'Not configured' },
    checking: { color: '#eab308', label: 'Connecting...' },
    connected: { color: '#22c55e', label: 'Connected to Ollama' },
    error: { color: '#ef4444', label: 'Connection failed' },
  }[connectionStatus];

  const topPadding = Platform.OS === 'web' ? Spacing.six : safeAreaInsets.top + Spacing.three;
  const bottomPadding = safeAreaInsets.bottom + BottomTabInset + Spacing.four;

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
              <ThemedText type="subtitle">Settings</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Connect your mobile app to Ollama running on your laptop via ngrok.
              </ThemedText>
            </View>

            {/* Connection Status Card */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <View style={styles.statusRow}>
                <View style={[styles.statusDot, { backgroundColor: statusMeta.color }]} />
                <ThemedText type="smallBold">{statusMeta.label}</ThemedText>
              </View>
              {endpoint ? (
                <ThemedText type="code" themeColor="textSecondary" numberOfLines={2}>
                  {endpoint}
                </ThemedText>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  Enter your ngrok URL below to get started.
                </ThemedText>
              )}
              {connectionError && (
                <ThemedText type="small" style={styles.errorText}>
                  {connectionError}
                </ThemedText>
              )}
            </ThemedView>

            {/* Endpoint Input Card */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">Ngrok Endpoint URL</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Requests from the Home chat tab will be sent to this address.
              </ThemedText>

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
                  onSubmitEditing={handleSave}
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

              {feedback && (
                <ThemedText
                  type="small"
                  style={feedback.type === 'success' ? styles.successText : styles.errorText}>
                  {feedback.text}
                </ThemedText>
              )}

              <View style={styles.buttonRow}>
                <Pressable
                  onPress={handleSave}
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
                      Save &amp; Test Connection
                    </ThemedText>
                  )}
                </Pressable>

                {endpoint.length > 0 && (
                  <Pressable
                    onPress={handleClear}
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

            {/* Available Models Card */}
            <ThemedView type="backgroundElement" style={styles.card}>
              <View style={styles.sectionHeader}>
                <ThemedText type="smallBold">
                  Available Models {models.length > 0 ? `(${models.length})` : ''}
                </ThemedText>
                {endpoint.length > 0 && (
                  <Pressable
                    onPress={() => refreshModels()}
                    disabled={isLoadingModels}
                    style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}>
                    <ThemedText type="linkPrimary">
                      {isLoadingModels ? 'Refreshing...' : 'Refresh'}
                    </ThemedText>
                  </Pressable>
                )}
              </View>

              {models.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {endpoint
                    ? 'No models loaded yet. Tap Refresh or check that Ollama has models pulled (`ollama list`).'
                    : 'Save an ngrok endpoint above to load models from your laptop.'}
                </ThemedText>
              ) : (
                <View style={styles.modelList}>
                  {models.map((item) => {
                    const isSelected = item.name === selectedModel;
                    const metaParts = [
                      item.details?.parameter_size,
                      item.details?.quantization_level,
                      formatModelSize(item.size),
                    ].filter(Boolean);

                    return (
                      <Pressable
                        key={item.name}
                        onPress={() => selectModel(item.name)}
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
                          <ThemedText type="smallBold">{item.name}</ThemedText>
                          {metaParts.length > 0 && (
                            <ThemedText type="code" themeColor="textSecondary">
                              {metaParts.join(' · ')}
                            </ThemedText>
                          )}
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
              <ThemedText type="smallBold">Laptop Setup Commands</ThemedText>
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
});
