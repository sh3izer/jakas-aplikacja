/**
 * Design-system primitives. Everything visual goes through these so the look
 * stays consistent and themable.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { radius, space, useTheme } from '../theme';
import type { ProductStatus } from '../core/types';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function tap(kind: 'light' | 'medium' | 'success' | 'warning' = 'light') {
  if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  else if (kind === 'warning') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  else Haptics.impactAsync(kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

type Variant = 'title' | 'heading' | 'body' | 'label' | 'caption' | 'number';

const textStyles = StyleSheet.create({
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6 },
  heading: { fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 16, fontWeight: '400' },
  label: { fontSize: 14, fontWeight: '500' },
  caption: { fontSize: 12.5, fontWeight: '500' },
  number: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
});

export function T({ v = 'body', color, style, children, ...rest }: { v?: Variant; color?: string; style?: StyleProp<TextStyle>; children?: React.ReactNode; numberOfLines?: number; selectable?: boolean; testID?: string }) {
  const t = useTheme();
  const base = textStyles[v];
  const defaultColor = v === 'caption' ? t.textMuted : t.text;
  return (
    <Text style={[base, { color: color ?? defaultColor }, style]} {...rest}>
      {children}
    </Text>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Pressable with a subtle spring scale — the app's universal touch feedback. */
export function Press({ onPress, onLongPress, style, children, disabled, haptic = true, accessibilityLabel, hitSlop, testID }: {
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  disabled?: boolean;
  haptic?: boolean;
  accessibilityLabel?: string;
  hitSlop?: number;
  testID?: string;
}) {
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPressIn={() => s.set(withSpring(0.97, { damping: 20, stiffness: 400 }))}
      onPressOut={() => s.set(withSpring(1, { damping: 15, stiffness: 300 }))}
      onPress={() => {
        if (haptic) tap();
        onPress?.();
      }}
      onLongPress={onLongPress ? () => {
        tap('medium');
        onLongPress();
      } : undefined}
      style={[anim, style, disabled && { opacity: 0.45 }]}
    >
      {children}
    </AnimatedPressable>
  );
}

export function Button({ title, onPress, kind = 'primary', icon, disabled, loading, style, testID }: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const t = useTheme();
  const bg = { primary: t.text, secondary: t.surfaceAlt, ghost: 'transparent', danger: t.danger }[kind];
  const fg = { primary: t.bg, secondary: t.text, ghost: t.text, danger: '#fff' }[kind];
  return (
    <Press testID={testID} onPress={onPress} disabled={disabled || loading} style={[styles.button, { backgroundColor: bg }, style]} accessibilityLabel={title}>
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Ionicons name={icon} size={19} color={fg} style={{ marginRight: 8 }} /> : null}
          <T v="heading" color={fg}>{title}</T>
        </>
      )}
    </Press>
  );
}

export function IconButton({ icon, onPress, label, size = 22, style, color, bg }: { icon: IconName; onPress: () => void; label: string; size?: number; style?: StyleProp<ViewStyle>; color?: string; bg?: string }) {
  const t = useTheme();
  return (
    <Press onPress={onPress} accessibilityLabel={label} hitSlop={8} style={[styles.iconButton, { backgroundColor: bg ?? t.surfaceAlt }, style]}>
      <Ionicons name={icon} size={size} color={color ?? t.text} />
    </Press>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }, style]}>{children}</View>;
}

export function Chip({ label, active, onPress, icon, testID }: { label: string; active?: boolean; onPress: () => void; icon?: IconName; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} style={[styles.chip, { backgroundColor: active ? t.text : t.surfaceAlt }]} accessibilityLabel={label}>
      {icon ? <Ionicons name={icon} size={15} color={active ? t.bg : t.text} style={{ marginRight: 6 }} /> : null}
      <T v="label" color={active ? t.bg : t.text}>{label}</T>
    </Press>
  );
}

/**
 * Browsers draw their own focus outline around inputs; inside our rounded
 * fields it sticks out past the edges. Focus is shown by the field border.
 */
export const noWebOutline = (Platform.OS === 'web' ? { outlineStyle: 'none', outlineWidth: 0 } : {}) as TextStyle;

export function Field({ label, suffix, right, warning, containerStyle, style, onFocus, onBlur, ...rest }: TextInputProps & { label?: string; suffix?: string; right?: React.ReactNode; warning?: string | null; containerStyle?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={containerStyle}>
      {label ? <T v="caption" style={{ marginBottom: 6 }}>{label}</T> : null}
      <View style={[styles.field, { backgroundColor: t.surfaceAlt, borderColor: warning ? t.warning : focused ? t.textMuted : 'transparent' }]}>
        <TextInput
          placeholderTextColor={t.textFaint}
          style={[{ flex: 1, minWidth: 0, color: t.text, fontSize: 17, paddingVertical: 12 }, noWebOutline, style]}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {suffix ? <T v="label" color={t.textMuted}>{suffix}</T> : null}
        {right}
      </View>
      {warning?.trim() ? <T v="caption" color={t.warning} style={{ marginTop: 4 }}>{warning}</T> : null}
    </View>
  );
}

export function StatusBadge({ status, compact }: { status: ProductStatus; compact?: boolean }) {
  const t = useTheme();
  const map: Record<ProductStatus, { label: string; icon: IconName; color: string }> = {
    verified: { label: 'Zweryfikowane', icon: 'checkmark-circle', color: t.success },
    community: { label: 'Open Food Facts', icon: 'people-circle', color: t.textMuted },
    user: { label: 'Własny', icon: 'person-circle', color: t.textMuted },
    unverified: { label: 'Niezweryfikowane', icon: 'alert-circle', color: t.warning },
  };
  const m = map[status];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Ionicons name={m.icon} size={13} color={m.color} />
      {!compact ? <T v="caption" color={m.color} style={{ marginLeft: 3 }}>{m.label}</T> : null}
    </View>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.sectionTitle}>
      <T v="caption" style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}>{children}</T>
      {right}
    </View>
  );
}

export function Empty({ icon, title, text }: { icon: IconName; title: string; text?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space(10), paddingHorizontal: space(6) }}>
      <View style={[styles.emptyIcon, { backgroundColor: t.surfaceAlt }]}>
        <Ionicons name={icon} size={26} color={t.textMuted} />
      </View>
      <T v="heading" style={{ textAlign: 'center' }}>{title}</T>
      {text ? <T v="label" color={t.textMuted} style={{ textAlign: 'center', marginTop: 6, lineHeight: 20 }}>{text}</T> : null}
    </View>
  );
}

export function Divider() {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />;
}

export function Notice({ kind = 'warning', children }: { kind?: 'warning' | 'info'; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: kind === 'warning' ? t.warningBg : t.surfaceAlt }]}>
      <Ionicons name={kind === 'warning' ? 'alert-circle' : 'information-circle'} size={18} color={kind === 'warning' ? t.warning : t.textMuted} />
      <T v="label" color={kind === 'warning' ? t.warning : t.textMuted} style={{ flex: 1, marginLeft: 8, lineHeight: 19 }}>{children}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { height: 54, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(5) },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, padding: space(5), borderWidth: StyleSheet.hairlineWidth },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center' },
  field: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, paddingHorizontal: 14, borderWidth: 1.5 },
  sectionTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space(2), marginTop: space(6), paddingHorizontal: space(1) },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  notice: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: radius.md, padding: 12 },
});

/** Header used at the top of modal screens. */
export function SheetHeader({ title, onClose, right, closeIcon = 'close' }: { title: string; onClose: () => void; right?: React.ReactNode; closeIcon?: IconName }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(2) }}>
      <IconButton icon={closeIcon} label="Zamknij" onPress={onClose} />
      <T v="heading" style={{ flex: 1, textAlign: 'center' }} numberOfLines={1}>{title}</T>
      <View style={{ minWidth: 40, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}
