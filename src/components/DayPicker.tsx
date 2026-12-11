/**
 * Top day bar. Collapsed: title + date with prev/next arrows. Tap to expand a
 * month calendar (animated height) with dots on days that have entries and a
 * "Dziś" shortcut. Everything happens inside the home screen.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing, interpolate } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { addDays, addMonths, dayTitle, daySubtitle, fromDayKey, monthGrid, monthTitle, todayKey, WEEKDAYS_SHORT } from '../core/dates';
import { radius, space, useTheme } from '../theme';
import { Press, T } from './ui';

const CAL_HEIGHT = 330;

export function DayPicker({ day, onChange, markedDays, onMonthChange }: {
  day: string;
  onChange: (d: string) => void;
  markedDays: Set<string>;
  onMonthChange?: (anyDay: string) => void;
}) {
  const t = useTheme();
  const today = todayKey();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(day);
  const [shownDay, setShownDay] = useState(day);
  if (shownDay !== day) {
    // Selected day changed from outside: show its month (state adjusted during render).
    setShownDay(day);
    setMonth(day);
  }
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(open ? 1 : 0, { duration: 320, easing: Easing.bezier(0.2, 0.9, 0.1, 1) });
  }, [open, progress]);
  useEffect(() => onMonthChange?.(month), [month, onMonthChange]);

  const calStyle = useAnimatedStyle(() => ({
    height: progress.value * CAL_HEIGHT,
    opacity: interpolate(progress.value, [0, 0.4, 1], [0, 0.2, 1]),
  }));
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.value * 180}deg` }] }));

  const grid = useMemo(() => monthGrid(month), [month]);
  const pick = (d: string) => {
    onChange(d);
    setOpen(false);
  };

  return (
    <View style={[styles.wrap, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.bar}>
        <Press onPress={() => onChange(addDays(day, -1))} accessibilityLabel="Poprzedni dzień" style={[styles.arrow, { backgroundColor: t.surfaceAlt }]}>
          <Ionicons name="chevron-back" size={18} color={t.text} />
        </Press>
        <Press testID="day-toggle" onPress={() => setOpen((o) => !o)} style={styles.center} accessibilityLabel={`Wybrany dzień: ${dayTitle(day, today)} ${daySubtitle(day, today)}. Rozwiń kalendarz`}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T v="heading">{dayTitle(day, today)}</T>
            <Animated.View style={[{ marginLeft: 4 }, chevron]}>
              <Ionicons name="chevron-down" size={16} color={t.textMuted} />
            </Animated.View>
          </View>
          <T v="caption">{daySubtitle(day, today)}</T>
        </Press>
        <Press onPress={() => onChange(addDays(day, 1))} accessibilityLabel="Następny dzień" style={[styles.arrow, { backgroundColor: t.surfaceAlt }]}>
          <Ionicons name="chevron-forward" size={18} color={t.text} />
        </Press>
      </View>

      <Animated.View style={[{ overflow: 'hidden' }, calStyle]} pointerEvents={open ? 'auto' : 'none'}>
        <View style={styles.monthRow}>
          <Press onPress={() => setMonth(addMonths(month, -1))} accessibilityLabel="Poprzedni miesiąc" hitSlop={8}>
            <Ionicons name="chevron-back" size={20} color={t.textMuted} />
          </Press>
          <T v="label">{monthTitle(month)}</T>
          <Press onPress={() => setMonth(addMonths(month, 1))} accessibilityLabel="Następny miesiąc" hitSlop={8}>
            <Ionicons name="chevron-forward" size={20} color={t.textMuted} />
          </Press>
        </View>
        <View style={styles.week}>
          {WEEKDAYS_SHORT.map((w) => (
            <T key={w} v="caption" color={t.textFaint} style={styles.cellText}>{w}</T>
          ))}
        </View>
        <View style={styles.grid}>
          {grid.map(({ key, inMonth }) => {
            const selected = key === day;
            const isToday = key === today;
            return (
              <Press key={key} haptic={false} onPress={() => pick(key)} style={styles.cell} accessibilityLabel={`${fromDayKey(key).getDate()} ${monthTitle(key)}`}>
                <View style={[styles.cellInner, selected && { backgroundColor: t.text }, !selected && isToday && { borderWidth: 1.5, borderColor: t.accent }]}>
                  <T v="label" color={selected ? t.bg : inMonth ? t.text : t.textFaint} style={{ fontVariant: ['tabular-nums'] }}>
                    {fromDayKey(key).getDate()}
                  </T>
                </View>
                <View style={[styles.dot, { backgroundColor: markedDays.has(key) ? t.accent : 'transparent' }]} />
              </Press>
            );
          })}
        </View>
        <View style={styles.footer}>
          <Press onPress={() => pick(today)} style={[styles.todayBtn, { backgroundColor: t.surfaceAlt }]} accessibilityLabel="Wróć do dzisiaj">
            <Ionicons name="today-outline" size={15} color={t.text} />
            <T v="label" style={{ marginLeft: 6 }}>Dziś</T>
          </Press>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  bar: { flexDirection: 'row', alignItems: 'center', padding: space(2) },
  arrow: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', paddingVertical: 2 },
  monthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space(5), paddingTop: space(1), paddingBottom: space(2) },
  week: { flexDirection: 'row', paddingHorizontal: space(2) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space(2) },
  cell: { width: `${100 / 7}%`, height: 38, alignItems: 'center', justifyContent: 'center' },
  cellText: { width: `${100 / 7}%`, textAlign: 'center', marginBottom: 4 },
  cellInner: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, marginTop: 1 },
  footer: { alignItems: 'center', paddingTop: space(1) },
  todayBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 32, borderRadius: radius.pill },
});
