import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ModelPickerModal } from '@/components/model-picker-modal';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useSettings } from '@/context/settings-context';
import { useTheme } from '@/hooks/use-theme';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelLabel?: string;
  error?: string;
}

const STARTER_PROMPTS = [
  'Explain quantum computing in simple terms',
  'Write a clean TypeScript debounce function',
  'Give me 5 creative weekend project ideas',
];

export default function SastaGPTScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const { availableModels, selectedProvider, selectedModel, executeLLMRequest } = useSettings();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);

  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const activeModelObj = availableModels.find(
    (m) => m.provider === selectedProvider && m.model === selectedModel
  );
  const hasProvider = availableModels.length > 0 && Boolean(selectedProvider && selectedModel);

  const scrollToBottom = () => {
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 60);
  };

  const handleSend = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? inputText).trim();
    if (!prompt || isSending) return;

    if (!hasProvider) {
      router.push('/settings');
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: prompt,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!overridePrompt) {
      setInputText('');
    }
    setIsSending(true);
    scrollToBottom();

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const historyPayload = nextMessages
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const response = await executeLLMRequest({
        messages: historyPayload,
        signal: controller.signal,
      });

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: response.content,
        modelLabel: activeModelObj
          ? `${activeModelObj.providerLabel} · ${activeModelObj.label}`
          : response.model,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (error) {
      const errMessage =
        error instanceof Error ? error.message : 'Failed to get response from LLM.';
      const errorMsg: ChatMessage = {
        id: `error-${Date.now()}`,
        role: 'assistant',
        content: errMessage,
        modelLabel: activeModelObj?.label ?? selectedModel,
        error: errMessage,
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      abortControllerRef.current = null;
      setIsSending(false);
      scrollToBottom();
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
  };

  const handleClearChat = () => {
    if (isSending) {
      abortControllerRef.current?.abort();
    }
    setMessages([]);
  };

  const topPadding = Platform.OS === 'web' ? Spacing.four : safeAreaInsets.top + Spacing.two;
  const bottomInset = Platform.OS === 'web' ? Spacing.three : safeAreaInsets.bottom + Spacing.two;

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    const isError = Boolean(item.error);

    return (
      <View style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowBot]}>
        <View
          style={[
            styles.bubble,
            isUser
              ? styles.userBubble
              : [
                  styles.botBubble,
                  {
                    backgroundColor: isError ? '#ef444418' : theme.backgroundElement,
                    borderColor: isError ? '#ef4444' : 'transparent',
                    borderWidth: isError ? 1 : 0,
                  },
                ],
          ]}>
          <ThemedText
            selectable
            style={[
              styles.bubbleText,
              isUser && styles.userBubbleText,
              isError && styles.errorText,
            ]}>
            {item.content}
          </ThemedText>
          {!isUser && item.modelLabel && (
            <ThemedText type="code" themeColor="textSecondary" style={styles.modelTag}>
              {item.modelLabel}
            </ThemedText>
          )}
        </View>
      </View>
    );
  };

  return (
    <ThemedView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[styles.container, { paddingTop: topPadding, paddingBottom: bottomInset }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.backgroundElement }]}>
            <View style={styles.headerLeft}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={8}
                style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
                <SymbolView
                  name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                  tintColor={theme.text}
                  size={20}
                />
              </Pressable>
              <ThemedText type="smallBold">SastaGPT</ThemedText>
            </View>

            <View style={styles.headerActions}>
              <Pressable
                onPress={() => setIsModelModalOpen(true)}
                style={({ pressed }) => [
                  styles.modelPill,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.backgroundSelected,
                  },
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="small" numberOfLines={1} style={styles.modelPillText}>
                  {activeModelObj
                    ? `${activeModelObj.providerLabel}: ${activeModelObj.label}`
                    : 'Select LLM'}
                </ThemedText>
                <SymbolView
                  name={{ ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'expand_more' }}
                  tintColor={theme.textSecondary}
                  size={14}
                />
              </Pressable>

              {messages.length > 0 && (
                <Pressable
                  onPress={handleClearChat}
                  hitSlop={8}
                  style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                  <SymbolView
                    name={{ ios: 'trash', android: 'delete_outline', web: 'delete' }}
                    tintColor={theme.textSecondary}
                    size={18}
                  />
                </Pressable>
              )}
            </View>
          </View>

          {/* Chat Area */}
          {!hasProvider ? (
            <View style={styles.emptyState}>
              <ThemedView type="backgroundElement" style={styles.emptyCard}>
                <SymbolView
                  name={{ ios: 'bolt.horizontal.fill', android: 'hub', web: 'hub' }}
                  tintColor="#3c87f7"
                  size={36}
                />
                <ThemedText type="smallBold" style={styles.emptyTitle}>
                  No LLM Provider Configured
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  Configure Laptop Ollama or a cloud API key (OpenAI, Gemini, Claude, Grok) in
                  Middleware Settings.
                </ThemedText>
                <Pressable
                  onPress={() => router.push('/settings')}
                  style={({ pressed }) => [styles.setupButton, pressed && styles.pressed]}>
                  <ThemedText type="smallBold" style={styles.setupButtonText}>
                    Open Settings
                  </ThemedText>
                </Pressable>
              </ThemedView>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.welcomeBox}>
                <ThemedText type="subtitle" style={styles.welcomeTitle}>
                  SastaGPT
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  Powered by Middleware · {activeModelObj?.providerLabel} ({activeModelObj?.label})
                </ThemedText>

                <View style={styles.promptList}>
                  {STARTER_PROMPTS.map((prompt) => (
                    <Pressable
                      key={prompt}
                      onPress={() => handleSend(prompt)}
                      style={({ pressed }) => [
                        styles.promptChip,
                        {
                          backgroundColor: theme.backgroundElement,
                          borderColor: theme.backgroundSelected,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText type="small">{prompt}</ThemedText>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
              keyExtractor={(item) => item.id}
              renderItem={renderMessage}
              contentContainerStyle={styles.messageList}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
              ListFooterComponent={
                isSending ? (
                  <View style={[styles.messageRow, styles.messageRowBot]}>
                    <View
                      style={[
                        styles.bubble,
                        styles.botBubble,
                        styles.loadingBubble,
                        { backgroundColor: theme.backgroundElement },
                      ]}>
                      <ActivityIndicator size="small" color="#3c87f7" />
                      <ThemedText type="small" themeColor="textSecondary">
                        Thinking via {activeModelObj?.providerLabel ?? 'Middleware'}...
                      </ThemedText>
                    </View>
                  </View>
                ) : undefined
              }
            />
          )}

          {/* Input Bar */}
          <View
            style={[
              styles.inputBar,
              {
                backgroundColor: theme.backgroundElement,
                borderColor: theme.backgroundSelected,
              },
            ]}>
            <TextInput
              style={[styles.textInput, { color: theme.text }]}
              value={inputText}
              onChangeText={setInputText}
              placeholder={hasProvider ? 'Ask anything...' : 'Configure an LLM in Settings first'}
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={4000}
              editable={hasProvider}
            />
            {isSending ? (
              <Pressable
                onPress={handleStop}
                style={({ pressed }) => [styles.stopButton, pressed && styles.pressed]}>
                <SymbolView
                  name={{ ios: 'stop.fill', android: 'stop', web: 'stop' }}
                  tintColor="#ffffff"
                  size={16}
                />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => handleSend()}
                disabled={!inputText.trim() || !hasProvider}
                style={({ pressed }) => [
                  styles.sendButton,
                  (!inputText.trim() || !hasProvider) && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <SymbolView
                  name={{ ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' }}
                  tintColor="#ffffff"
                  size={18}
                />
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      <ModelPickerModal visible={isModelModalOpen} onClose={() => setIsModelModalOpen(false)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
  },
  flex: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  backBtn: {
    padding: Spacing.one,
    marginLeft: -Spacing.one,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexShrink: 1,
  },
  modelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.one + 2,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 210,
  },
  modelPillText: {
    flexShrink: 1,
  },
  iconBtn: {
    padding: Spacing.one,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.two,
  },
  emptyCard: {
    width: '100%',
    maxWidth: 380,
    padding: Spacing.four,
    borderRadius: Spacing.three,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyTitle: {
    marginTop: Spacing.one,
    textAlign: 'center',
  },
  emptySubtitle: {
    textAlign: 'center',
  },
  setupButton: {
    marginTop: Spacing.two,
    backgroundColor: '#3c87f7',
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.four,
    borderRadius: Spacing.two,
  },
  setupButtonText: {
    color: '#ffffff',
  },
  welcomeBox: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: Spacing.two,
  },
  welcomeTitle: {
    textAlign: 'center',
  },
  promptList: {
    width: '100%',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  promptChip: {
    padding: Spacing.three,
    borderRadius: Spacing.two + 4,
    borderWidth: 1,
  },
  messageList: {
    paddingVertical: Spacing.three,
    gap: Spacing.two + 2,
  },
  messageRow: {
    flexDirection: 'row',
    width: '100%',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowBot: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '84%',
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.three,
  },
  userBubble: {
    backgroundColor: '#3c87f7',
    borderBottomRightRadius: Spacing.one,
  },
  botBubble: {
    borderBottomLeftRadius: Spacing.one,
  },
  loadingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 22,
  },
  userBubbleText: {
    color: '#ffffff',
  },
  errorText: {
    color: '#ef4444',
  },
  modelTag: {
    marginTop: Spacing.one,
    fontSize: 11,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: Spacing.three + 4,
    borderWidth: 1,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one + 2,
    paddingVertical: Spacing.one + 2,
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    maxHeight: 120,
    minHeight: 36,
    paddingVertical: Platform.OS === 'ios' ? Spacing.one + 2 : Spacing.one,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#3c87f7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.4,
  },
});
