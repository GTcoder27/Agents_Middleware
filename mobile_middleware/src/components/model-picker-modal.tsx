import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AvailableModel } from '@/constants/providers';
import { Spacing } from '@/constants/theme';
import { useSettings } from '@/context/settings-context';
import { useTheme } from '@/hooks/use-theme';

interface ModelPickerModalProps {
  visible: boolean;
  onClose: () => void;
}

export function ModelPickerModal({ visible, onClose }: ModelPickerModalProps) {
  const theme = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    endpoint,
    availableModels,
    selectedProvider,
    selectedModel,
    isLoadingModels,
    selectProviderAndModel,
    refreshModels,
  } = useSettings();

  const handleSelect = async (item: AvailableModel) => {
    await selectProviderAndModel(item.provider, item.model);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable style={styles.modalOverlayDismiss} onPress={onClose} />
        <ThemedView
          style={[
            styles.modalSheet,
            {
              paddingBottom: safeAreaInsets.bottom + Spacing.three,
              borderColor: theme.backgroundSelected,
            },
          ]}>
          <View style={styles.modalHeader}>
            <ThemedText type="smallBold">Choose Active LLM</ThemedText>
            <View style={styles.modalHeaderActions}>
              {endpoint ? (
                <Pressable
                  onPress={() => refreshModels()}
                  disabled={isLoadingModels}
                  style={({ pressed }) => [pressed && styles.pressed]}>
                  <ThemedText type="linkPrimary">
                    {isLoadingModels ? 'Syncing...' : 'Refresh Ollama'}
                  </ThemedText>
                </Pressable>
              ) : null}
              <Pressable
                onPress={onClose}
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

          {availableModels.length === 0 ? (
            <View style={styles.modalEmpty}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
                No LLM providers configured yet. Add your Laptop Ollama ngrok URL or a cloud API key
                in Middleware Settings.
              </ThemedText>
              <Pressable
                onPress={() => {
                  onClose();
                  router.push('/settings');
                }}
                style={({ pressed }) => [styles.setupButton, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.setupButtonText}>
                  Open Middleware Settings
                </ThemedText>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={availableModels}
              keyExtractor={(item) => `${item.provider}:${item.model}`}
              style={styles.modalList}
              contentContainerStyle={styles.modalListContent}
              renderItem={({ item }) => {
                const isSelected =
                  item.provider === selectedProvider && item.model === selectedModel;
                return (
                  <Pressable
                    onPress={() => handleSelect(item)}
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
                      <ThemedText type="smallBold">{item.label}</ThemedText>
                      <ThemedText type="code" themeColor="textSecondary">
                        {item.providerLabel}
                        {item.meta ? ` · ${item.meta}` : ''}
                      </ThemedText>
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
  );
}

const styles = StyleSheet.create({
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
    maxHeight: '72%',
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
  pressed: {
    opacity: 0.75,
  },
});
