import React, { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeDialog, getDialog, subscribeDialog } from './dialogStore';
import { Divider, Press, T } from './ui';
import { radius, space, useTheme } from '../theme';

/** Renders dialogs / action sheets opened via components/actions on web. */
export function DialogHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const d = useSyncExternalStore(subscribeDialog, getDialog, getDialog);
  if (!d) return null;
  const cancel = d.buttons.find((b) => b.style === 'cancel');
  const main = d.sheet ? d.buttons.filter((b) => b !== cancel) : d.buttons;
  const press = (fn?: () => void) => {
    closeDialog();
    fn?.();
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => press(cancel?.onPress)}>
      <Pressable style={[styles.backdrop, { backgroundColor: t.overlay, justifyContent: d.sheet ? 'flex-end' : 'center' }]} onPress={() => press(cancel?.onPress)} accessibilityLabel="Zamknij">
        <Pressable testID="dialog" onPress={() => {}} style={[d.sheet ? styles.sheet : styles.dialog, { paddingBottom: d.sheet ? insets.bottom + space(2) : 0 }]}>
          <View style={[styles.card, { backgroundColor: t.surface }]}>
            <View style={{ padding: space(4), alignItems: 'center' }}>
              <T v={d.sheet ? 'label' : 'heading'} color={d.sheet ? t.textMuted : t.text} style={{ textAlign: 'center' }}>{d.title}</T>
              {d.message ? <T v="label" color={t.textMuted} style={{ textAlign: 'center', marginTop: 6, lineHeight: 20 }}>{d.message}</T> : null}
            </View>
            {main.map((b) => (
              <View key={b.text}>
                <Divider />
                <Press onPress={() => press(b.onPress)} style={styles.btn} accessibilityLabel={b.text}>
                  <T v="heading" color={b.style === 'destructive' ? t.danger : b.style === 'cancel' ? t.textMuted : t.accent} style={{ fontWeight: b.style === 'cancel' ? '500' : '600' }}>{b.text}</T>
                </Press>
              </View>
            ))}
          </View>
          {d.sheet && cancel ? (
            <Press onPress={() => press(cancel.onPress)} style={[styles.card, styles.btn, { backgroundColor: t.surface, marginTop: space(2) }]} accessibilityLabel={cancel.text}>
              <T v="heading">{cancel.text}</T>
            </Press>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, padding: space(3) },
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  dialog: { width: '100%', maxWidth: 340, alignSelf: 'center' },
  card: { borderRadius: radius.lg, overflow: 'hidden' },
  btn: { minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4) },
});
