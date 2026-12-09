import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ModelPickerModal } from '@/components/model-picker-modal';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { INTEGRATED_APPS } from '@/constants/apps';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useSettings } from '@/context/settings-context';
import { useTheme } from '@/hooks/use-theme';

export default function MessageQueueScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    availableModels,
    selectedProvider,
    selectedModel,
    isLLMConnected,
    holdInQueue,
    setHoldInQueue,
    queuesByApp,
    totalQueuedCount,
    processQueuedMessage,
    processAppQueue,
    removeQueuedMessage,
    clearAppQueue,
  } = useSettings();

  const [selectedAppId, setSelectedAppId] = useState<string>(INTEGRATED_APPS[0]?.id ?? 'sastagpt');
  const [processingAppId, setProcessingAppId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeModelObj = availableModels.find(
    (m) => m.provider === selectedProvider && m.model === selectedModel
  );

  const selectedApp =
    INTEGRATED_APPS.find((a) => a.id === selectedAppId) ?? INTEGRATED_APPS[0];
  const appQueue = queuesByApp[selectedApp.id] ?? [];

  const handleProcessAllForApp = async (appId: string) => {
    setFeedback(null);
    setProcessingAppId(appId);
    try {
      const result = await processAppQueue(appId);
      setFeedback(
        `Processed ${result.processed} message${result.processed === 1 ? '' : 's'}${
          result.failed > 0 ? ` (${result.failed} failed)` : ''
        }.`
      );
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleProcessSingle = async (appId: string, messageId: string) => {
    setFeedback(null);
    const res = await processQueuedMessage(appId, messageId);
    if (res.ok) {
      setFeedback('Message processed and removed from queue.');
    } else if (res.error) {
      setFeedback(res.error);
    }
  };

  const topPadding = Platform.OS === 'web' ? Spacing.four : safeAreaInsets.top + Spacing.two;
  const bottomPadding = Platform.OS === 'web' ? Spacing.four : safeAreaInsets.bottom + Spacing.four;

  return (
    <ThemedView style={styles.screen}>
      <View style={[styles.container, { paddingTop: topPadding }]}>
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
            <View>
              <ThemedText type="smallBold">Message Queue</ThemedText>
              <ThemedText type="code" themeColor="textSecondary">
                {totalQueuedCount} total queued
              </ThemedText>
            </View>
          </View>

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
                { backgroundColor: isLLMConnected ? '#22c55e' : '#ef4444' },
              ]}
            />
            <ThemedText type="small" numberOfLines={1} style={styles.modelPillText}>
              {isLLMConnected && activeModelObj
                ? `${activeModelObj.providerLabel}: ${activeModelObj.label}`
                : 'Offline'}
            </ThemedText>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
          showsVerticalScrollIndicator={false}>
          {/* Hold in Queue Toggle */}
          <ThemedView type="backgroundElement" style={styles.holdCard}>
            <View style={styles.holdTextWrap}>
              <ThemedText type="smallBold">Hold Messages in Queue</ThemedText>
              <ThemedText type="code" themeColor="textSecondary">
                Keep new messages in SQLite queue even when an LLM is online
              </ThemedText>
            </View>
            <Switch
              value={holdInQueue}
              onValueChange={(val) => void setHoldInQueue(val)}
              trackColor={{ false: theme.backgroundSelected, true: '#3c87f7' }}
            />
          </ThemedView>

          {/* Offline / Online Banner */}
          {!isLLMConnected && (
            <ThemedView
              type="backgroundElement"
              style={[styles.noticeCard, { borderColor: '#eab30850' }]}>
              <ThemedText type="smallBold">No LLM Connected</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Connect Laptop Ollama or add a cloud API key in Settings before processing queued
                messages.
              </ThemedText>
            </ThemedView>
          )}

          {feedback && (
            <ThemedView type="backgroundElement" style={styles.feedbackCard}>
              <ThemedText type="small">{feedback}</ThemedText>
            </ThemedView>
          )}

          {/* Integrated App Selector */}
          <View style={styles.appTabsRow}>
            {INTEGRATED_APPS.map((app) => {
              const count = (queuesByApp[app.id] ?? []).length;
              const isSelected = app.id === selectedApp.id;
              return (
                <Pressable
                  key={app.id}
                  onPress={() => setSelectedAppId(app.id)}
                  style={({ pressed }) => [
                    styles.appTab,
                    {
                      backgroundColor: isSelected
                        ? theme.backgroundSelected
                        : theme.backgroundElement,
                      borderColor: isSelected ? app.iconBgColor : 'transparent',
                    },
                    pressed && styles.pressed,
                  ]}>
                  <View style={[styles.appDot, { backgroundColor: app.iconBgColor }]} />
                  <ThemedText type="smallBold">{app.name}</ThemedText>
                  <View
                    style={[
                      styles.countBadge,
                      {
                        backgroundColor:
                          count > 0 ? app.iconBgColor : theme.background,
                      },
                    ]}>
                    <ThemedText
                      type="code"
                      style={[
                        styles.countText,
                        { color: count > 0 ? '#ffffff' : theme.textSecondary },
                      ]}>
                      {count}
                    </ThemedText>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {/* Selected App Queue Actions */}
          <View style={styles.queueHeader}>
            <ThemedText type="smallBold">
              {selectedApp.name} Queue ({appQueue.length})
            </ThemedText>
            {appQueue.length > 0 && (
              <View style={styles.queueActions}>
                <Pressable
                  onPress={() => handleProcessAllForApp(selectedApp.id)}
                  disabled={!isLLMConnected || processingAppId === selectedApp.id}
                  style={({ pressed }) => [
                    styles.processAllBtn,
                    (!isLLMConnected || processingAppId === selectedApp.id) && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  {processingAppId === selectedApp.id ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <ThemedText type="smallBold" style={styles.processAllText}>
                      Process All
                    </ThemedText>
                  )}
                </Pressable>

                <Pressable
                  onPress={() => clearAppQueue(selectedApp.id)}
                  disabled={processingAppId === selectedApp.id}
                  style={({ pressed }) => [
                    styles.clearBtn,
                    { borderColor: theme.backgroundSelected },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Clear
                  </ThemedText>
                </Pressable>
              </View>
            )}
          </View>

          {/* Queued Messages List */}
          {appQueue.length === 0 ? (
            <ThemedView type="backgroundElement" style={styles.emptyCard}>
              <SymbolView
                name={{ ios: 'tray', android: 'inbox', web: 'inbox' }}
                tintColor={theme.textSecondary}
                size={32}
              />
              <ThemedText type="smallBold">Queue is Empty</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
                Messages sent in {selectedApp.name} while offline (no API key and no active Ollama
                connection) will appear here.
              </ThemedText>
            </ThemedView>
          ) : (
            <View style={styles.list}>
              {appQueue.map((item, idx) => {
                const isProcessing = item.status === 'processing';
                return (
                  <ThemedView
                    key={item.id}
                    type="backgroundElement"
                    style={styles.queueItemCard}>
                    <View style={styles.itemMetaRow}>
                      <ThemedText type="code" themeColor="textSecondary">
                        #{idx + 1} · {new Date(item.createdAt).toLocaleTimeString()}
                      </ThemedText>
                      <ThemedText
                        type="code"
                        style={{
                          color:
                            item.status === 'failed'
                              ? '#ef4444'
                              : item.status === 'processing'
                                ? '#3c87f7'
                                : '#eab308',
                        }}>
                        {item.status.toUpperCase()}
                      </ThemedText>
                    </View>

                    <ThemedText style={styles.promptText}>{item.prompt}</ThemedText>

                    {item.error && (
                      <ThemedText type="small" style={styles.errorText}>
                        {item.error}
                      </ThemedText>
                    )}

                    <View style={styles.itemActions}>
                      <Pressable
                        onPress={() => handleProcessSingle(selectedApp.id, item.id)}
                        disabled={!isLLMConnected || isProcessing}
                        style={({ pressed }) => [
                          styles.processOneBtn,
                          (!isLLMConnected || isProcessing) && styles.disabled,
                          pressed && styles.pressed,
                        ]}>
                        {isProcessing ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <ThemedText type="smallBold" style={styles.processAllText}>
                            Process Now
                          </ThemedText>
                        )}
                      </Pressable>

                      <Pressable
                        onPress={() => removeQueuedMessage(selectedApp.id, item.id)}
                        disabled={isProcessing}
                        style={({ pressed }) => [
                          styles.deleteBtn,
                          { borderColor: theme.backgroundSelected },
                          pressed && styles.pressed,
                        ]}>
                        <ThemedText type="small" style={styles.errorText}>
                          Remove
                        </ThemedText>
                      </Pressable>
                    </View>
                  </ThemedView>
                );
              })}
            </View>
          )}
        </ScrollView>
      </View>

      <ModelPickerModal visible={pickerOpen} onClose={() => setPickerOpen(false)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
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
  modelPillText: {
    flexShrink: 1,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  scrollContent: {
    paddingTop: Spacing.three,
    gap: Spacing.three,
  },
  noticeCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.one,
  },
  holdCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  holdTextWrap: {
    flex: 1,
    gap: 2,
  },
  feedbackCard: {
    padding: Spacing.two + 4,
    borderRadius: Spacing.two,
  },
  appTabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  appTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two + 4,
    borderWidth: 1.5,
  },
  appDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
  },
  queueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  queueActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  processAllBtn: {
    backgroundColor: '#3c87f7',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 3,
    borderRadius: Spacing.two,
    minWidth: 96,
    alignItems: 'center',
  },
  processAllText: {
    color: '#ffffff',
  },
  clearBtn: {
    borderWidth: 1,
    paddingHorizontal: Spacing.two + 4,
    paddingVertical: Spacing.one + 3,
    borderRadius: Spacing.two,
  },
  emptyCard: {
    padding: Spacing.four,
    borderRadius: Spacing.three,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyText: {
    textAlign: 'center',
  },
  list: {
    gap: Spacing.two + 2,
  },
  queueItemCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  itemMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  promptText: {
    fontSize: 15,
    lineHeight: 21,
  },
  errorText: {
    color: '#ef4444',
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  processOneBtn: {
    backgroundColor: '#3c87f7',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
    borderRadius: Spacing.two,
    minWidth: 108,
    alignItems: 'center',
  },
  deleteBtn: {
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
    borderRadius: Spacing.two,
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.45,
  },
});
