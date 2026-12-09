import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useCallback, useRef, useState } from 'react';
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

const APP_ID = 'sastagpt';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelLabel?: string;
  error?: string;
  queueId?: string;
}

const STARTER_PROMPTS = [
  'Explain quantum computing in simple terms',
  'Write a clean TypeScript debounce function',
  'Give me 5 creative weekend project ideas',
];

export default function SastaGPTScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    availableModels,
    selectedProvider,
    selectedModel,
    isLLMConnected,
    holdInQueue,
    shouldQueueMessages,
    setHoldInQueue,
    queuesByApp,
    executeLLMRequest,
    enqueueMessage,
    processQueuedMessage,
    consumeProcessedResults,
  } = useSettings();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);

  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const appQueue = queuesByApp[APP_ID] ?? [];

  const activeModelObj = availableModels.find(
    (m) => m.provider === selectedProvider && m.model === selectedModel
  );

  // Restore persisted DB queued messages & sync any messages processed from Settings -> Message Queue
  useFocusEffect(
    useCallback(() => {
      const processed = consumeProcessedResults(APP_ID);
      if (appQueue.length === 0 && processed.length === 0) return;

      setMessages((prev) => {
        const next = [...prev];

        for (const q of appQueue) {
          const userId = `user-${q.id}`;
          if (!next.some((m) => m.id === userId || m.queueId === q.id)) {
            next.push({
              id: userId,
              role: 'user',
              content: q.prompt,
              queueId: q.id,
            });
          }
        }

        for (const res of processed) {
          const userId = `user-${res.queueId}`;
          const assistantId = `assistant-${res.queueId}`;
          if (!next.some((m) => m.id === userId || m.queueId === res.queueId)) {
            next.push({
              id: userId,
              role: 'user',
              content: res.prompt,
            });
          }
          if (!next.some((m) => m.id === assistantId)) {
            next.push({
              id: assistantId,
              role: 'assistant',
              content: res.content,
              modelLabel: res.modelLabel,
            });
          }
        }
        return next;
      });
    }, [appQueue, consumeProcessedResults])
  );

  const scrollToBottom = () => {
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 60);
  };

  const handleSend = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? inputText).trim();
    if (!prompt || isSending) return;

    const historyPayload = messages
      .filter((m) => !m.error && !m.queueId)
      .map((m) => ({ role: m.role, content: m.content }));

    if (!overridePrompt) {
      setInputText('');
    }

    // Queue mode: either offline (!isLLMConnected) or user enabled Hold in Queue
    if (shouldQueueMessages) {
      const queued = await enqueueMessage(APP_ID, prompt, historyPayload);
      const userMsg: ChatMessage = {
        id: `user-${queued.id}`,
        role: 'user',
        content: prompt,
        queueId: queued.id,
      };
      setMessages((prev) =>
        prev.some((m) => m.id === userMsg.id || m.queueId === queued.id)
          ? prev
          : [...prev, userMsg]
      );
      scrollToBottom();
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: prompt,
    };

    setMessages((prev) => [...prev, userMsg]);
    setIsSending(true);
    scrollToBottom();

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await executeLLMRequest({
        messages: [...historyPayload, { role: 'user', content: prompt }],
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

  const handleProcessNow = async (queueId: string) => {
    const result = await processQueuedMessage(APP_ID, queueId, { recordResult: false });
    if (result.ok && result.response) {
      const modelLabel = activeModelObj
        ? `${activeModelObj.providerLabel} · ${activeModelObj.label}`
        : result.response.model;

      const assistantId = `assistant-${queueId}`;
      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.queueId === queueId ? { ...m, queueId: undefined } : m
        );
        if (updated.some((m) => m.id === assistantId)) {
          return updated;
        }
        return [
          ...updated,
          {
            id: assistantId,
            role: 'assistant',
            content: result.response!.content,
            modelLabel,
          },
        ];
      });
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
    const queuedItem = item.queueId
      ? appQueue.find((q) => q.id === item.queueId)
      : undefined;
    const isProcessingThis = queuedItem?.status === 'processing';

    return (
      <View style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowBot]}>
        <View style={[styles.messageColumn, isUser ? styles.alignEnd : styles.alignStart]}>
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
            {!isUser && Boolean(item.modelLabel) && (
              <ThemedText type="code" themeColor="textSecondary" style={styles.modelTag}>
                {item.modelLabel}
              </ThemedText>
            )}
          </View>

          {queuedItem && (
            <View style={styles.queueActionRow}>
              <ThemedText type="code" style={styles.queuedBadgeText}>
                {isProcessingThis ? 'Processing...' : 'Queued (Offline)'}
              </ThemedText>
              <Pressable
                onPress={() => handleProcessNow(queuedItem.id)}
                disabled={isProcessingThis}
                style={({ pressed }) => [
                  styles.processNowBtn,
                  isProcessingThis && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                {isProcessingThis ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <ThemedText type="code" style={styles.processNowText}>
                    Process Now
                  </ThemedText>
                )}
              </Pressable>
            </View>
          )}

          {Boolean(queuedItem?.error) && (
            <ThemedText type="code" style={[styles.errorText, styles.queueErrorText]}>
              {queuedItem?.error}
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
              {isLLMConnected && (
                <Pressable
                  onPress={() => void setHoldInQueue(!holdInQueue)}
                  style={({ pressed }) => [
                    styles.holdBtn,
                    {
                      backgroundColor: holdInQueue ? '#eab30824' : theme.backgroundElement,
                      borderColor: holdInQueue ? '#eab308' : theme.backgroundSelected,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText
                    type="code"
                    style={{
                      color: holdInQueue ? '#eab308' : theme.textSecondary,
                      fontSize: 11,
                      fontWeight: '600',
                    }}>
                    {holdInQueue ? 'Held' : 'Hold'}
                  </ThemedText>
                </Pressable>
              )}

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
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: isLLMConnected ? '#22c55e' : '#eab308' },
                  ]}
                />
                <ThemedText type="small" numberOfLines={1} style={styles.modelPillText}>
                  {isLLMConnected && activeModelObj
                    ? `${activeModelObj.providerLabel}: ${activeModelObj.label}`
                    : 'Offline (Queue Mode)'}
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

          {/* Offline / Queue Hold Banner */}
          {shouldQueueMessages && (
            <Pressable
              onPress={() =>
                isLLMConnected ? void setHoldInQueue(false) : router.push('/settings')
              }
              style={({ pressed }) => [
                styles.offlineBanner,
                { backgroundColor: theme.backgroundElement },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.offlineBannerText}>
                {isLLMConnected
                  ? 'Queue Hold active: new messages are held in SQLite queue. Tap here to resume auto-send.'
                  : 'Offline mode: messages are saved to SastaGPT queue. Tap to connect an LLM in Settings.'}
              </ThemedText>
            </Pressable>
          )}

          {/* Chat Area */}
          {messages.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.welcomeBox}>
                <ThemedText type="subtitle" style={styles.welcomeTitle}>
                  SastaGPT
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  {!shouldQueueMessages
                    ? `Powered by Middleware · ${activeModelObj?.providerLabel} (${activeModelObj?.label})`
                    : isLLMConnected
                      ? 'Queue Hold Mode · Messages will be held in SQLite queue'
                      : 'Offline Queue Mode · Messages will be queued until an LLM connects'}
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
              placeholder={
                shouldQueueMessages
                  ? 'Queue mode: message will be held in queue...'
                  : 'Ask anything...'
              }
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={4000}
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
                disabled={!inputText.trim()}
                style={({ pressed }) => [
                  styles.sendButton,
                  !inputText.trim() && styles.disabled,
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
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.one + 2,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 210,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modelPillText: {
    flexShrink: 1,
  },
  iconBtn: {
    padding: Spacing.one,
  },
  holdBtn: {
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: Spacing.one + 1,
    borderRadius: 999,
    borderWidth: 1,
  },
  offlineBanner: {
    marginTop: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
  offlineBannerText: {
    textAlign: 'center',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.two,
  },
  emptySubtitle: {
    textAlign: 'center',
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
  messageColumn: {
    maxWidth: '84%',
    gap: 4,
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  bubble: {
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
  queueActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  queuedBadgeText: {
    color: '#eab308',
    fontSize: 11,
  },
  processNowBtn: {
    backgroundColor: '#3c87f7',
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 4,
    borderRadius: 999,
  },
  processNowText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
  queueErrorText: {
    fontSize: 11,
    textAlign: 'right',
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
