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

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  modelLabel?: string;
}

const SUGGESTIONS = [
  'Spent $12.50 on coffee and lunch today',
  'How much did I spend today?',
  'List all my expenses this week',
];

export default function ExpenseTrackerScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const { availableModels, selectedProvider, selectedModel, executeLLMRequest } = useSettings();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [todayTotal, setTodayTotal] = useState<number>(0);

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
      refreshTodayTotal();
    }, [refreshTodayTotal])
  );

  const activeModelObj = availableModels.find(
    (m) => m.provider === selectedProvider && m.model === selectedModel
  );
  const hasProvider = availableModels.length > 0 && Boolean(selectedProvider && selectedModel);

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    if (!hasProvider) {
      router.push('/settings');
      return;
    }

    const history = messages
      .filter((m): m is ChatMessage & { role: 'user' | 'assistant' } => m.role !== 'error')
      .map((m) => ({ role: m.role, content: m.text }));

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!overrideText) setInput('');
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
                  Today: ${todayTotal.toFixed(2)}
                </ThemedText>
              </View>
            </View>

            <View style={styles.headerActions}>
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

          {/* Status / Setup Banner */}
          {dbError ? (
            <ThemedView type="backgroundElement" style={styles.noticeCard}>
              <ThemedText type="small" style={styles.errorText}>
                {dbError}
              </ThemedText>
            </ThemedView>
          ) : !hasProvider ? (
            <ThemedView type="backgroundElement" style={styles.noticeCard}>
              <ThemedText type="smallBold">No LLM Provider Configured</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Configure Laptop Ollama or a cloud API key in Middleware Settings to start tracking
                expenses with AI.
              </ThemedText>
              <Pressable
                style={({ pressed }) => [styles.setupButton, pressed && styles.pressed]}
                onPress={() => router.push('/settings')}>
                <ThemedText type="smallBold" style={styles.setupButtonText}>
                  Open Settings
                </ThemedText>
              </Pressable>
            </ThemedView>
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
                  Stored locally in SQLite · LLM handled by Middleware
                </ThemedText>
                <View style={styles.suggestionsWrap}>
                  {SUGGESTIONS.map((s) => (
                    <Pressable
                      key={s}
                      disabled={!hasProvider || sending}
                      style={({ pressed }) => [
                        styles.suggestionChip,
                        {
                          backgroundColor: theme.backgroundElement,
                          borderColor: theme.backgroundSelected,
                        },
                        !hasProvider && styles.disabled,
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
              return (
                <View
                  style={[
                    styles.messageRow,
                    isUser ? styles.messageRowUser : styles.messageRowBot,
                  ]}>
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
                    {item.modelLabel ? (
                      <ThemedText type="code" themeColor="textSecondary" style={styles.modelTag}>
                        {item.modelLabel}
                      </ThemedText>
                    ) : null}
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
                hasProvider
                  ? 'e.g. Spent $18 on dinner or How much this week?'
                  : 'Configure an LLM in Settings first...'
              }
              placeholderTextColor={theme.textSecondary}
              style={[styles.textInput, { color: theme.text }]}
              multiline
              editable={hasProvider}
            />
            <Pressable
              onPress={() => handleSend()}
              disabled={!input.trim() || !hasProvider || sending}
              style={({ pressed }) => [
                styles.sendButton,
                (!input.trim() || !hasProvider || sending) && styles.disabled,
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
    gap: Spacing.one,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.one + 2,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  modelPillText: {
    flexShrink: 1,
  },
  iconBtn: {
    padding: Spacing.one,
  },
  noticeCard: {
    marginTop: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  setupButton: {
    backgroundColor: '#10A37F',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
  },
  setupButtonText: {
    color: '#ffffff',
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
  bubble: {
    maxWidth: '84%',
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
