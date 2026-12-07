import { router } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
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
import { PROVIDER_MAP } from '@/constants/providers';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useApiKeys } from '@/context/api-keys-context';
import { useTheme } from '@/hooks/use-theme';
import { ChatMessage, sendChatMessage } from '@/services/llm-client';

const STARTER_PROMPTS = [
  'Explain quantum computing in simple terms',
  'Write a clean TypeScript debounce function',
  'Give me 5 creative weekend project ideas',
];

export default function HomeScreen() {
  const theme = useTheme();
  const {
    apiKeys,
    isLoaded,
    configuredProviders,
    selectedProvider,
    selectedModel,
    selectProviderAndModel,
  } = useApiKeys();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const activeProviderConfig = selectedProvider ? PROVIDER_MAP[selectedProvider] : null;
  const activeModelConfig = useMemo(() => {
    if (!activeProviderConfig || !selectedModel) return null;
    return (
      activeProviderConfig.models.find((m) => m.id === selectedModel) ??
      activeProviderConfig.models[0]
    );
  }, [activeProviderConfig, selectedModel]);

  const hasConfiguredProvider = configuredProviders.length > 0 && !!selectedProvider && !!selectedModel;

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isSending || !selectedProvider || !selectedModel) {
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };

    const historyForApi = [
      ...messages.filter((m) => !m.isError).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: text },
    ];

    if (!overrideText) {
      setInput('');
    }
    setMessages((prev) => [...prev, userMsg]);
    setIsSending(true);
    scrollToBottom();

    try {
      const reply = await sendChatMessage({
        provider: selectedProvider,
        model: selectedModel,
        apiKey: apiKeys[selectedProvider],
        messages: historyForApi,
      });

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: reply,
        provider: selectedProvider,
        modelLabel: activeModelConfig?.label ?? selectedModel,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Something went wrong while contacting the model.';
      const errorMsg: ChatMessage = {
        id: `error-${Date.now()}`,
        role: 'assistant',
        content: message,
        provider: selectedProvider,
        modelLabel: activeModelConfig?.label ?? selectedModel,
        isError: true,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsSending(false);
      scrollToBottom();
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        {!isUser && item.modelLabel ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.modelTag}>
            {item.isError ? `${item.modelLabel} · Error` : item.modelLabel}
          </ThemedText>
        ) : null}
        <View
          style={[
            styles.bubble,
            isUser
              ? styles.userBubble
              : item.isError
              ? styles.errorBubble
              : { backgroundColor: theme.backgroundElement },
          ]}>
          <ThemedText
            selectable
            style={[
              styles.messageText,
              {
                color: isUser
                  ? '#FFFFFF'
                  : item.isError
                  ? '#EF4444'
                  : theme.text,
              },
            ]}>
            {item.content}
          </ThemedText>
        </View>
      </View>
    );
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}>
          {/* Top Header with Model Selector */}
          <View
            style={[
              styles.header,
              { borderBottomColor: theme.backgroundSelected },
            ]}>
            <Pressable
              onPress={() => {
                if (hasConfiguredProvider) {
                  setModelPickerOpen(true);
                } else {
                  router.push('/settings');
                }
              }}
              style={({ pressed }) => [
                styles.modelSelectorPill,
                {
                  backgroundColor: theme.backgroundElement,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}>
              {activeProviderConfig ? (
                <View
                  style={[
                    styles.providerDot,
                    { backgroundColor: activeProviderConfig.accentColor },
                  ]}
                />
              ) : null}
              <ThemedText type="smallBold" numberOfLines={1} style={styles.selectorLabel}>
                {hasConfiguredProvider && activeProviderConfig && activeModelConfig
                  ? `${activeProviderConfig.name} · ${activeModelConfig.label}`
                  : 'Add API Key'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {hasConfiguredProvider ? '▾' : '→'}
              </ThemedText>
            </Pressable>

            {messages.length > 0 ? (
              <Pressable
                onPress={() => setMessages([])}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.clearChatButton,
                  {
                    backgroundColor: theme.backgroundElement,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}>
                <ThemedText type="small" themeColor="textSecondary">
                  New Chat
                </ThemedText>
              </Pressable>
            ) : null}
          </View>

          {/* Chat Body */}
          {!isLoaded ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="large" />
            </View>
          ) : !hasConfiguredProvider ? (
            <View style={styles.centerState}>
              <ThemedView type="backgroundElement" style={styles.emptyCard}>
                <ThemedText type="subtitle" style={styles.emptyTitle}>
                  SastaGPT
                </ThemedText>
                <ThemedText
                  type="default"
                  themeColor="textSecondary"
                  style={styles.emptySubtitle}>
                  Add an API key for Gemini, OpenAI, Claude, or Grok in Settings to start chatting.
                </ThemedText>
                <Pressable
                  onPress={() => router.push('/settings')}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { opacity: pressed ? 0.85 : 1 },
                  ]}>
                  <ThemedText type="smallBold" style={styles.primaryButtonText}>
                    Open Settings
                  </ThemedText>
                </Pressable>
              </ThemedView>
            </View>
          ) : (
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(item) => item.id}
              renderItem={renderMessage}
              style={styles.flex}
              contentContainerStyle={[
                styles.listContent,
                messages.length === 0 && styles.emptyListContent,
              ]}
              onContentSizeChange={scrollToBottom}
              ListEmptyComponent={
                <View style={styles.chatWelcome}>
                  <ThemedText type="subtitle" style={styles.welcomeTitle}>
                    {activeModelConfig?.label}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.welcomeSub}>
                    Powered by {activeProviderConfig?.name}. Tap a prompt or type below.
                  </ThemedText>
                  <View style={styles.promptChips}>
                    {STARTER_PROMPTS.map((prompt) => (
                      <Pressable
                        key={prompt}
                        onPress={() => handleSend(prompt)}
                        style={({ pressed }) => [
                          styles.promptChip,
                          {
                            backgroundColor: theme.backgroundElement,
                            opacity: pressed ? 0.7 : 1,
                          },
                        ]}>
                        <ThemedText type="small">{prompt}</ThemedText>
                      </Pressable>
                    ))}
                  </View>
                </View>
              }
              ListFooterComponent={
                isSending ? (
                  <View style={styles.typingRow}>
                    <ThemedView type="backgroundElement" style={styles.typingBubble}>
                      <ActivityIndicator size="small" />
                      <ThemedText type="small" themeColor="textSecondary">
                        Thinking...
                      </ThemedText>
                    </ThemedView>
                  </View>
                ) : undefined
              }
            />
          )}

          {/* Composer */}
          <View
            style={[
              styles.composerContainer,
              {
                borderTopColor: theme.backgroundSelected,
                paddingBottom: BottomTabInset + Spacing.two,
              },
            ]}>
            <View
              style={[
                styles.composerBox,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.backgroundSelected,
                },
              ]}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={
                  hasConfiguredProvider
                    ? `Message ${activeModelConfig?.label ?? 'AI'}...`
                    : 'Configure an API key in Settings first...'
                }
                placeholderTextColor={theme.textSecondary}
                editable={hasConfiguredProvider && !isSending}
                multiline
                maxLength={4000}
                onSubmitEditing={() => {
                  if (Platform.OS === 'web') {
                    void handleSend();
                  }
                }}
                style={[styles.composerInput, { color: theme.text }]}
              />
              <Pressable
                onPress={() => handleSend()}
                disabled={!hasConfiguredProvider || isSending || input.trim().length === 0}
                style={({ pressed }) => [
                  styles.sendButton,
                  {
                    backgroundColor:
                      hasConfiguredProvider && input.trim().length > 0 && !isSending
                        ? '#2563EB'
                        : theme.backgroundSelected,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}>
                <ThemedText
                  type="smallBold"
                  style={{
                    color:
                      hasConfiguredProvider && input.trim().length > 0 && !isSending
                        ? '#FFFFFF'
                        : theme.textSecondary,
                  }}>
                  ↑
                </ThemedText>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* Provider & Model Picker Modal */}
      <Modal
        visible={modelPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModelPickerOpen(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setModelPickerOpen(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.modalCard,
              { backgroundColor: theme.background, borderColor: theme.backgroundSelected },
            ]}>
            <View style={styles.modalHeader}>
              <ThemedText type="smallBold">Select Provider & Model</ThemedText>
              <Pressable onPress={() => setModelPickerOpen(false)} hitSlop={8}>
                <ThemedText type="small" themeColor="textSecondary">
                  Done
                </ThemedText>
              </Pressable>
            </View>

            <ScrollView style={styles.modalScroll}>
              {configuredProviders.map((provider) => (
                <View key={provider.id} style={styles.modalProviderSection}>
                  <View style={styles.modalProviderHeader}>
                    <View
                      style={[
                        styles.providerDot,
                        { backgroundColor: provider.accentColor },
                      ]}
                    />
                    <ThemedText type="smallBold">{provider.name}</ThemedText>
                  </View>

                  <View style={styles.modalModelList}>
                    {provider.models.map((model) => {
                      const isSelected =
                        selectedProvider === provider.id && selectedModel === model.id;
                      return (
                        <Pressable
                          key={model.id}
                          onPress={() => {
                            selectProviderAndModel(provider.id, model.id);
                            setModelPickerOpen(false);
                          }}
                          style={({ pressed }) => [
                            styles.modalModelRow,
                            {
                              backgroundColor: isSelected
                                ? 'rgba(37, 99, 235, 0.14)'
                                : theme.backgroundElement,
                              borderColor: isSelected ? '#2563EB' : 'transparent',
                              opacity: pressed ? 0.75 : 1,
                            },
                          ]}>
                          <ThemedText
                            type="small"
                            style={isSelected ? styles.selectedModelText : undefined}>
                            {model.label}
                          </ThemedText>
                          {isSelected ? (
                            <ThemedText type="small" style={styles.selectedCheck}>
                              ✓
                            </ThemedText>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>

            <Pressable
              onPress={() => {
                setModelPickerOpen(false);
                router.push('/settings');
              }}
              style={[
                styles.manageKeysButton,
                { borderTopColor: theme.backgroundSelected },
              ]}>
              <ThemedText type="linkPrimary">Manage API Keys in Settings</ThemedText>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingTop: Platform.OS === 'web' ? 76 : Spacing.two,
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  modelSelectorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.four,
    maxWidth: '75%',
  },
  providerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  selectorLabel: {
    flexShrink: 1,
  },
  clearChatButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.four,
  },
  centerState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  emptyCard: {
    width: '100%',
    maxWidth: 420,
    padding: Spacing.four,
    borderRadius: Spacing.four,
    alignItems: 'center',
    gap: Spacing.three,
  },
  emptyTitle: {
    textAlign: 'center',
  },
  emptySubtitle: {
    textAlign: 'center',
  },
  primaryButton: {
    backgroundColor: '#2563EB',
    paddingHorizontal: Spacing.four,
    paddingVertical: 12,
    borderRadius: Spacing.three,
    marginTop: Spacing.one,
  },
  primaryButtonText: {
    color: '#FFFFFF',
  },
  listContent: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    gap: Spacing.three,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  chatWelcome: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  welcomeTitle: {
    textAlign: 'center',
    fontSize: 24,
    lineHeight: 32,
  },
  welcomeSub: {
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  promptChips: {
    width: '100%',
    gap: Spacing.two,
    maxWidth: 460,
  },
  promptChip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
    borderRadius: Spacing.three,
  },
  messageRow: {
    gap: 4,
  },
  userRow: {
    alignItems: 'flex-end',
  },
  assistantRow: {
    alignItems: 'flex-start',
  },
  modelTag: {
    fontSize: 12,
    marginLeft: Spacing.one,
  },
  bubble: {
    maxWidth: '85%',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    borderRadius: Spacing.three,
  },
  userBubble: {
    backgroundColor: '#2563EB',
  },
  errorBubble: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  messageText: {
    fontSize: 15,
    lineHeight: 22,
  },
  typingRow: {
    alignItems: 'flex-start',
    marginTop: Spacing.one,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
  },
  composerContainer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composerBox: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderWidth: 1,
    borderRadius: Spacing.four,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one + 2,
    paddingVertical: Spacing.one + 2,
    gap: Spacing.two,
  },
  composerInput: {
    flex: 1,
    fontSize: 15,
    maxHeight: 120,
    paddingVertical: Platform.OS === 'ios' ? 8 : 6,
  },
  sendButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '75%',
    borderRadius: Spacing.four,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  modalScroll: {
    paddingHorizontal: Spacing.three,
  },
  modalProviderSection: {
    marginBottom: Spacing.three,
    gap: Spacing.two,
  },
  modalProviderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  modalModelList: {
    gap: Spacing.one + 2,
  },
  modalModelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    borderRadius: Spacing.two,
    borderWidth: 1,
  },
  selectedModelText: {
    fontWeight: '700',
    color: '#2563EB',
  },
  selectedCheck: {
    color: '#2563EB',
    fontWeight: '700',
  },
  manageKeysButton: {
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
