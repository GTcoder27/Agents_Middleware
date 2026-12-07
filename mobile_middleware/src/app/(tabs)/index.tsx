import { Href, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ModelPickerModal } from '@/components/model-picker-modal';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { INTEGRATED_APPS, IntegratedApp } from '@/constants/apps';
import { PROVIDER_LABELS } from '@/constants/providers';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useSettings } from '@/context/settings-context';
import { useTheme } from '@/hooks/use-theme';

export default function HomeLauncherScreen() {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    availableModels,
    selectedProvider,
    selectedModel,
    connectionStatus,
    configuredCloudProviders,
  } = useSettings();

  const [isModelModalOpen, setIsModelModalOpen] = useState(false);

  const activeModel = availableModels.find(
    (m) => m.provider === selectedProvider && m.model === selectedModel
  );

  const hasAnyProvider = availableModels.length > 0;
  const statusColor = hasAnyProvider
    ? '#22c55e'
    : connectionStatus === 'checking'
      ? '#eab308'
      : connectionStatus === 'error'
        ? '#ef4444'
        : theme.textSecondary;

  const topPadding = Platform.OS === 'web' ? Spacing.six : safeAreaInsets.top + Spacing.three;
  const bottomPadding =
    Platform.OS === 'web' ? Spacing.four : safeAreaInsets.bottom + BottomTabInset + Spacing.four;

  const handleOpenApp = (app: IntegratedApp) => {
    router.push(app.route as Href);
  };

  return (
    <ThemedView style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: topPadding, paddingBottom: bottomPadding },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          {/* Top Header & Active Middleware Pill */}
          <View style={styles.header}>
            <View style={styles.headerTitleBlock}>
              <ThemedText type="subtitle">AI Hub</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {INTEGRATED_APPS.length} Integrated Apps · Centralized LLM Gateway
              </ThemedText>
            </View>

            <Pressable
              onPress={() => setIsModelModalOpen(true)}
              style={({ pressed }) => [
                styles.llmPill,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.backgroundSelected,
                },
                pressed && styles.pressed,
              ]}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <ThemedText type="small" numberOfLines={1} style={styles.llmPillText}>
                {activeModel
                  ? `${activeModel.providerLabel}: ${activeModel.label}`
                  : 'Configure LLM'}
              </ThemedText>
              <SymbolView
                name={{ ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'expand_more' }}
                tintColor={theme.textSecondary}
                size={14}
              />
            </Pressable>
          </View>

          {/* Setup Prompt Banner if no provider configured */}
          {!hasAnyProvider && (
            <Pressable
              onPress={() => router.push('/settings')}
              style={({ pressed }) => [pressed && styles.pressed]}>
              <ThemedView
                type="backgroundElement"
                style={[styles.bannerCard, { borderColor: '#3c87f740' }]}>
                <View style={styles.bannerIconWrap}>
                  <SymbolView
                    name={{ ios: 'bolt.horizontal.fill', android: 'hub', web: 'hub' }}
                    tintColor="#3c87f7"
                    size={22}
                  />
                </View>
                <View style={styles.bannerTextWrap}>
                  <ThemedText type="smallBold">Connect an LLM Provider</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Add your Laptop Ollama ngrok URL or a cloud API key (OpenAI, Gemini, Claude,
                    Grok) once in Settings — all apps share it automatically.
                  </ThemedText>
                </View>
                <SymbolView
                  name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  tintColor={theme.textSecondary}
                  size={16}
                />
              </ThemedView>
            </Pressable>
          )}

          {/* Mobile App Icons Grid */}
          <View style={styles.sectionBlock}>
            <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionLabel}>
              APPS
            </ThemedText>

            <View style={styles.appGrid}>
              {INTEGRATED_APPS.map((app) => (
                <Pressable
                  key={app.id}
                  onPress={() => handleOpenApp(app)}
                  style={({ pressed }) => [
                    styles.appTile,
                    pressed && styles.appTilePressed,
                  ]}>
                  <View
                    style={[
                      styles.appIconSquircle,
                      { backgroundColor: app.iconBgColor },
                    ]}>
                    <SymbolView
                      name={app.iconName}
                      tintColor={app.iconTintColor}
                      size={32}
                    />
                  </View>
                  <ThemedText type="smallBold" numberOfLines={1} style={styles.appName}>
                    {app.name}
                  </ThemedText>
                  <ThemedText
                    type="code"
                    themeColor="textSecondary"
                    numberOfLines={1}
                    style={styles.appSubtitle}>
                    {app.subtitle}
                  </ThemedText>
                </Pressable>
              ))}

              {/* Settings App Icon on Launcher */}
              <Pressable
                onPress={() => router.push('/settings')}
                style={({ pressed }) => [
                  styles.appTile,
                  pressed && styles.appTilePressed,
                ]}>
                <View
                  style={[
                    styles.appIconSquircle,
                    { backgroundColor: theme.backgroundSelected },
                  ]}>
                  <SymbolView
                    name={{ ios: 'gearshape.fill', android: 'settings', web: 'settings' }}
                    tintColor={theme.text}
                    size={30}
                  />
                </View>
                <ThemedText type="smallBold" numberOfLines={1} style={styles.appName}>
                  LLM Gateway
                </ThemedText>
                <ThemedText
                  type="code"
                  themeColor="textSecondary"
                  numberOfLines={1}
                  style={styles.appSubtitle}>
                  Providers & Keys
                </ThemedText>
              </Pressable>
            </View>
          </View>

          {/* Middleware Status Summary Card */}
          <ThemedView type="backgroundElement" style={styles.statusCard}>
            <View style={styles.statusCardHeader}>
              <ThemedText type="smallBold">Middleware Status</ThemedText>
              <Pressable
                onPress={() => router.push('/settings')}
                style={({ pressed }) => [pressed && styles.pressed]}>
                <ThemedText type="linkPrimary">Manage</ThemedText>
              </Pressable>
            </View>

            <View style={styles.providerChipRow}>
              <View
                style={[
                  styles.providerChip,
                  { backgroundColor: theme.background, borderColor: theme.backgroundSelected },
                ]}>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor:
                        connectionStatus === 'connected'
                          ? '#22c55e'
                          : connectionStatus === 'error'
                            ? '#ef4444'
                            : theme.textSecondary,
                    },
                  ]}
                />
                <ThemedText type="code">
                  {PROVIDER_LABELS.ollama}
                </ThemedText>
              </View>

              {configuredCloudProviders.map((pid) => (
                <View
                  key={pid}
                  style={[
                    styles.providerChip,
                    { backgroundColor: theme.background, borderColor: theme.backgroundSelected },
                  ]}>
                  <View style={[styles.statusDot, { backgroundColor: '#22c55e' }]} />
                  <ThemedText type="code">{PROVIDER_LABELS[pid]}</ThemedText>
                </View>
              ))}
            </View>
          </ThemedView>
        </View>
      </ScrollView>

      <ModelPickerModal visible={isModelModalOpen} onClose={() => setIsModelModalOpen(false)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  innerColumn: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.four,
  },
  header: {
    gap: Spacing.two,
  },
  headerTitleBlock: {
    gap: 2,
  },
  llmPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 3,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  llmPillText: {
    flexShrink: 1,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
  bannerIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#3c87f718',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextWrap: {
    flex: 1,
    gap: 2,
  },
  sectionBlock: {
    gap: Spacing.three,
  },
  sectionLabel: {
    letterSpacing: 1,
    fontSize: 12,
  },
  appGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  appTile: {
    width: 96,
    alignItems: 'center',
    gap: 6,
    paddingVertical: Spacing.one,
  },
  appTilePressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }],
  },
  appIconSquircle: {
    width: 68,
    height: 68,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 4,
  },
  appName: {
    textAlign: 'center',
    fontSize: 13,
  },
  appSubtitle: {
    textAlign: 'center',
    fontSize: 10,
  },
  statusCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  statusCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  providerChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.75,
  },
});
