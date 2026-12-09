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
import {
  buildExpenseSystemPrompt,
  executeExpenseTool,
  EXPENSE_TOOL_DEFINITIONS,
  getTodayIso,
  getTotalExpense,
} from '@/services/expense-db';

const APP_ID = 'expense-tracker';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  modelLabel?: string;
  queueId?: string;
}

const SUGGESTIONS = [
  'Spent ₹250 on coffee and lunch today',
  'How much did I spend today?',
  'List all my expenses this week',
];

export default function ExpenseTrackerScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const listRef = useRef<FlatList<ChatMessage>>(null);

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
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [todayTotal, setTodayTotal] = useState<number>(0);

  const appQueue = queuesByApp[APP_ID] ?? [];

  const refreshTodayTotal = useCallback(async () => {
    setDbError(null);
    try {
      const totalRes = await getTotalExpense(getTodayIso());
      setTodayTotal(totalRes.total);
    } catch (err) {
      setDbError(
        err instanceof Error ? err.message : 'Failed to initialize local SQLite database.'
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshTodayTotal();
      const processed = consumeProcessedResults(APP_ID);
      if (appQueue.length === 0 && processed.length === 0) return;

      setMessages((prev) => {
        const next = [...prev];

        for (const q of appQueue) {
          const userId = `u-${q.id}`;
          if (!next.some((m) => m.id === userId || m.queueId === q.id)) {
            next.push({
              id: userId,
              role: 'user',
              text: q.prompt,
              queueId: q.id,
            });
          }
        }

        for (const res of processed) {
          const userId = `u-${res.queueId}`;
          const assistantId = `a-${res.queueId}`;
          if (!next.some((m) => m.id === userId || m.queueId === res.queueId)) {
            next.push({
              id: userId,
              role: 'user',
              text: res.prompt,
            });
          }
          if (!next.some((m) => m.id === assistantId)) {
            next.push({
              id: assistantId,
              role: 'assistant',
              text: res.content,
              modelLabel: res.modelLabel,
            });
          }
        }
        return next;
      });
    }, [appQueue, consumeProcessedResults, refreshTodayTotal])
  );

  const activeModelObj = availableModels.find(
    (m) => m.provider === selectedProvider && m.model === selectedModel
  );

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    const history = messages
      .filter(
        (m): m is ChatMessage & { role: 'user' | 'assistant' } =>
          m.role !== 'error' && !m.queueId
      )
      .map((m) => ({ role: m.role, content: m.text }));

    if (!overrideText) setInput('');

    // Queue mode: either offline (!isLLMConnected) or user enabled Hold in Queue
    if (shouldQueueMessages) {
      const queued = await enqueueMessage(APP_ID, text, history);
      const userMsg: ChatMessage = {
        id: `u-${queued.id}`,
        role: 'user',
        text,
        queueId: queued.id,
      };
      setMessages((prev) =>
        prev.some((m) => m.id === userMsg.id || m.queueId === queued.id)
          ? prev
          : [...prev, userMsg]
      );
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const response = await executeLLMRequest({
        messages: [...history, { role: 'user', content: text }],
        systemPrompt: buildExpenseSystemPrompt(),
        tools: EXPENSE_TOOL_DEFINITIONS,
        onToolCall: executeExpenseTool,
        temperature: 0.1,
      });

      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: response.content,
        modelLabel: activeModelObj
          ? `${activeModelObj.providerLabel} · ${activeModelObj.label}`
          : response.model,
      };
      setMessages((prev) => [...prev, aiMsg]);
      await refreshTodayTotal();
    } catch (err) {
      const errMsg: ChatMessage = {
        id: `e-${Date.now()}`,
        role: 'error',
        text: err instanceof Error ? err.message : 'Failed to get response.',
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setSending(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  const handleProcessNow = async (queueId: string) => {
    const result = await processQueuedMessage(APP_ID, queueId, { recordResult: false });
    if (result.ok && result.response) {
      const modelLabel = activeModelObj
        ? `${activeModelObj.providerLabel} · ${activeModelObj.label}`
        : result.response.model;

      const assistantId = `a-${queueId}`;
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
            text: result.response!.content,
            modelLabel,
          },
        ];
      });
      await refreshTodayTotal();
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  const topPadding = Platform.OS === 'web' ? Spacing.four : safeAreaInsets.top + Spacing.two;
  const bottomInset = Platform.OS === 'web' ? Spacing.three : safeAreaInsets.bottom + Spacing.two;

  return (
    <ThemedView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[styles.container, { paddingTop: topPadding, paddingBottom: bottomInset }]}>
          {/* Top Bar */}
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
              <View>
                <ThemedText type="smallBold">Expense Tracker</ThemedText>
                <ThemedText type="code" themeColor="textSecondary">
                  Today: ₹{todayTotal.toFixed(2)}
                </ThemedText>
              </View>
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
                onPress={() => setPickerOpen(true)}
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
                  onPress={() => setMessages([])}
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

          {/* Status / Offline Banner */}
          {dbError ? (
            <ThemedView type="backgroundElement" style={styles.noticeCard}>
              <ThemedText type="small" style={styles.errorText}>
                {dbError}
              </ThemedText>
            </ThemedView>
          ) : shouldQueueMessages ? (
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
                  ? 'Queue Hold active: expense requests are held in SQLite queue. Tap here to resume auto-send.'
                  : 'Offline mode: expense requests are saved to the Expense Tracker queue. Tap to connect an LLM in Settings.'}
              </ThemedText>
            </Pressable>
          ) : null}

          {/* Chat Messages */}
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            style={styles.chatList}
            contentContainerStyle={
              messages.length === 0 ? styles.emptyListContent : styles.listContent
            }
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <ThemedText type="smallBold" style={styles.emptyTitle}>
                  Track expenses in natural language
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  {!shouldQueueMessages
                    ? 'Stored locally in SQLite · LLM handled by Middleware'
                    : isLLMConnected
                      ? 'Queue Hold Mode · Expenses will be held in SQLite queue'
                      : 'Offline Queue Mode · Expenses will be queued until an LLM connects'}
                </ThemedText>
                <View style={styles.suggestionsWrap}>
                  {SUGGESTIONS.map((s) => (
                    <Pressable
                      key={s}
                      disabled={sending}
                      style={({ pressed }) => [
                        styles.suggestionChip,
                        {
                          backgroundColor: theme.backgroundElement,
                          borderColor: theme.backgroundSelected,
                        },
                        pressed && styles.pressed,
                      ]}
                      onPress={() => handleSend(s)}>
                      <ThemedText type="small">{s}</ThemedText>
                    </Pressable>
                  ))}
                </View>
              </View>
            }
            renderItem={({ item }) => {
              const isUser = item.role === 'user';
              const isError = item.role === 'error';
              const queuedItem = item.queueId
                ? appQueue.find((q) => q.id === item.queueId)
                : undefined;
              const isProcessingThis = queuedItem?.status === 'processing';

              return (
                <View
                  style={[
                    styles.messageRow,
                    isUser ? styles.messageRowUser : styles.messageRowBot,
                  ]}>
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
                        {item.text}
                      </ThemedText>
                      {Boolean(item.modelLabel) && (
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
            }}
            ListFooterComponent={
              sending ? (
                <View style={[styles.messageRow, styles.messageRowBot]}>
                  <View
                    style={[
                      styles.bubble,
                      styles.botBubble,
                      styles.loadingBubble,
                      { backgroundColor: theme.backgroundElement },
                    ]}>
                    <ActivityIndicator size="small" color="#10A37F" />
                    <ThemedText type="small" themeColor="textSecondary">
                      Running expense tools...
                    </ThemedText>
                  </View>
                </View>
              ) : undefined
            }
          />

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
              value={input}
              onChangeText={setInput}
              placeholder={
                shouldQueueMessages
                  ? 'Queue mode: expense request will be held in queue...'
                  : 'e.g. Spent ₹350 on dinner or How much this week?'
              }
              placeholderTextColor={theme.textSecondary}
              style={[styles.textInput, { color: theme.text }]}
              multiline
            />
            <Pressable
              onPress={() => handleSend()}
              disabled={!input.trim() || sending}
              style={({ pressed }) => [
                styles.sendButton,
                (!input.trim() || sending) && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <SymbolView
                name={{ ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' }}
                tintColor="#ffffff"
                size={18}
              />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <ModelPickerModal visible={pickerOpen} onClose={() => setPickerOpen(false)} />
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
    maxWidth: 200,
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
  noticeCard: {
    marginTop: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
    alignItems: 'flex-start',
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
  chatList: {
    flex: 1,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  listContent: {
    paddingVertical: Spacing.three,
    gap: Spacing.two + 2,
  },
  emptyState: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  emptyTitle: {
    textAlign: 'center',
  },
  emptySubtitle: {
    textAlign: 'center',
  },
  suggestionsWrap: {
    width: '100%',
    maxWidth: 420,
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  suggestionChip: {
    padding: Spacing.three,
    borderRadius: Spacing.two + 4,
    borderWidth: 1,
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
    backgroundColor: '#10A37F',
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
    backgroundColor: '#10A37F',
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
    backgroundColor: '#10A37F',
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
