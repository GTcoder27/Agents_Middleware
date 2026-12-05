import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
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
import {
  ChatMessage,
  formatModelSize,
  OllamaChatMessage,
  sendOllamaChat,
} from '@/services/ollama';

const STARTER_PROMPTS = [
  'Explain how local LLMs work in 3 sentences.',
  'Write a clean Python function to check palindromes.',
  'Give me 3 quick tips for better focus.',
];

export default function HomeChatScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    endpoint,
    selectedModel,
    models,
    isLoadingModels,
    connectionStatus,
    selectModel,
    refreshModels,
  } = useSettings();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);

  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 60);
  };

  const handleSend = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? inputText).trim();
    if (!prompt || isSending) {
      return;
    }
    if (!endpoint) {
      router.push('/settings');
      return;
    }
    if (!selectedModel) {
      setIsModelModalOpen(true);
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: Date.now(),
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

    const historyPayload: OllamaChatMessage[] = nextMessages
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const result = await sendOllamaChat(
        endpoint,
        selectedModel,
        historyPayload,
        controller.signal
      );

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: result.content,
        model: selectedModel,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (error) {
      const errMessage =
        error instanceof Error ? error.message : 'Failed to get response from Ollama.';
      const errorMsg: ChatMessage = {
        id: `error-${Date.now()}`,
        role: 'assistant',
        content: errMessage,
        model: selectedModel,
        createdAt: Date.now(),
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

  const statusColor =
    connectionStatus === 'connected'
      ? '#22c55e'
      : connectionStatus === 'error'
        ? '#ef4444'
        : connectionStatus === 'checking'
          ? '#eab308'
          : theme.textSecondary;

  const topPadding = Platform.OS === 'web' ? Spacing.six : safeAreaInsets.top + Spacing.two;
  const bottomInset =
    Platform.OS === 'web' ? Spacing.three : safeAreaInsets.bottom + BottomTabInset + Spacing.one;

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
          {!isUser && item.model && (
            <ThemedText type="code" themeColor="textSecondary" style={styles.modelTag}>
              {item.model}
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
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}>
        <View style={[styles.container, { paddingTop: topPadding, paddingBottom: bottomInset }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.backgroundElement }]}>
            <View style={styles.headerLeft}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <ThemedText type="smallBold">Ollama Chat</ThemedText>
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
                  {selectedModel || 'Select Model'}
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
          {!endpoint ? (
            <View style={styles.emptyState}>
              <ThemedView type="backgroundElement" style={styles.emptyCard}>
                <SymbolView
                  name={{ ios: 'server.rack', android: 'dns', web: 'dns' }}
                  tintColor="#3c87f7"
                  size={36}
                />
                <ThemedText type="smallBold" style={styles.emptyTitle}>
                  Connect Your Laptop
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  Save your ngrok endpoint in the Settings tab to start chatting with your local
                  Ollama models.
                </ThemedText>
                <Pressable
                  onPress={() => router.push('/settings')}
                  style={({ pressed }) => [styles.setupButton, pressed && styles.pressed]}>
                  <ThemedText type="smallBold" style={styles.setupButtonText}>
                    Go to Settings
                  </ThemedText>
                </Pressable>
              </ThemedView>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.welcomeBox}>
                <ThemedText type="subtitle" style={styles.welcomeTitle}>
                  Ask Ollama
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  {selectedModel
                    ? `Using ${selectedModel} on your laptop`
                    : 'Choose a model above to start chatting'}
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
                        Thinking on laptop...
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
              placeholder={endpoint ? 'Ask a question...' : 'Configure endpoint in Settings first'}
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={4000}
              editable={Boolean(endpoint)}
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
                disabled={!inputText.trim() || !endpoint}
                style={({ pressed }) => [
                  styles.sendButton,
                  (!inputText.trim() || !endpoint) && styles.disabled,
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

      {/* Model Selection Modal */}
      <Modal
        visible={isModelModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsModelModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalOverlayDismiss} onPress={() => setIsModelModalOpen(false)} />
          <ThemedView
            style={[
              styles.modalSheet,
              {
                paddingBottom: safeAreaInsets.bottom + Spacing.three,
                borderColor: theme.backgroundSelected,
              },
            ]}>
            <View style={styles.modalHeader}>
              <ThemedText type="smallBold">Choose LLM Model</ThemedText>
              <View style={styles.modalHeaderActions}>
                {endpoint ? (
                  <Pressable
                    onPress={() => refreshModels()}
                    disabled={isLoadingModels}
                    style={({ pressed }) => [pressed && styles.pressed]}>
                    <ThemedText type="linkPrimary">
                      {isLoadingModels ? 'Loading...' : 'Refresh'}
                    </ThemedText>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => setIsModelModalOpen(false)}
                  hitSlop={8}
                  style={({ pressed }) => [pressed && styles.pressed]}>
                  <SymbolView
                    name={{ ios: 'xmark.circle.fill', android: 'close', web: 'close' }}
                    tintColor={theme.textSecondary}
                    size={22}
                  />
                </Pressable>
              </View>
            </View>

            {models.length === 0 ? (
              <View style={styles.modalEmpty}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                  {endpoint
                    ? 'No models found. Make sure Ollama is running and has models pulled.'
                    : 'No ngrok endpoint configured yet.'}
                </ThemedText>
                <Pressable
                  onPress={() => {
                    setIsModelModalOpen(false);
                    router.push('/settings');
                  }}
                  style={({ pressed }) => [styles.setupButton, pressed && styles.pressed]}>
                  <ThemedText type="smallBold" style={styles.setupButtonText}>
                    Open Settings
                  </ThemedText>
                </Pressable>
              </View>
            ) : (
              <FlatList
                data={models}
                keyExtractor={(item) => item.name}
                style={styles.modalList}
                contentContainerStyle={styles.modalListContent}
                renderItem={({ item }) => {
                  const isSelected = item.name === selectedModel;
                  const meta = [
                    item.details?.parameter_size,
                    item.details?.quantization_level,
                    formatModelSize(item.size),
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <Pressable
                      onPress={() => {
                        selectModel(item.name);
                        setIsModelModalOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.modalModelRow,
                        {
                          backgroundColor: isSelected
                            ? theme.backgroundSelected
                            : theme.backgroundElement,
                          borderColor: isSelected ? '#3c87f7' : 'transparent',
                        },
                        pressed && styles.pressed,
                      ]}>
                      <View style={styles.modalModelInfo}>
                        <ThemedText type="smallBold">{item.name}</ThemedText>
                        {meta ? (
                          <ThemedText type="code" themeColor="textSecondary">
                            {meta}
                          </ThemedText>
                        ) : null}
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
                }}
              />
            )}
          </ThemedView>
        </View>
      </Modal>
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
    gap: Spacing.two,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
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
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  modalOverlayDismiss: {
    flex: 1,
  },
  modalSheet: {
    borderTopLeftRadius: Spacing.three + 4,
    borderTopRightRadius: Spacing.three + 4,
    borderTopWidth: 1,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    maxHeight: '70%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.three,
  },
  modalHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  modalEmpty: {
    paddingVertical: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  modalList: {
    flexGrow: 0,
  },
  modalListContent: {
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  modalModelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.three,
    borderRadius: Spacing.two + 2,
    borderWidth: 1,
  },
  modalModelInfo: {
    flex: 1,
    gap: 2,
    paddingRight: Spacing.two,
  },
});
