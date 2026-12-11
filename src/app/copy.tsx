import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Chip, Press, SheetHeader, T, tap } from '../components/ui';
import { showError } from '../components/actions';
import { WEEKDAYS_SHORT, addDays, addMonths, dayTitle, daySubtitle, fromDayKey, monthGrid, monthTitle, todayKey } from '../core/dates';
import { getRepo } from '../services/database';
import { notifyDataChanged, selectDay, useSelectedDay } from '../state/store';
import { radius, space, useTheme } from '../theme';

/** Copy selected entries (or a whole day) to another day. */
export default function Copy() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { ids, fromDay } = useLocalSearchParams<{ ids?: string; fromDay?: string }>();
  const current = useSelectedDay();
  const today = todayKey();
  const [target, setTarget] = useState(addDays(current, 1));
  const [month, setMonth] = useState(target);
  const grid = useMemo(() => monthGrid(month), [month]);
  const idList = ids ? ids.split(',').filter(Boolean) : [];

  const run = async () => {
    try {
      const repo = await getRepo();
      const n = fromDay ? await repo.copyDay(fromDay, target) : await repo.copyEntries(idList, target);
      notifyDataChanged();
      tap('success');
      if (n > 0) selectDay(target);
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  const quick = [
    { label: 'Wczoraj', key: addDays(today, -1) },
    { label: 'Dziś', key: today },
    { label: 'Jutro', key: addDays(today, 1) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SheetHeader title={fromDay ? 'Kopiuj cały dzień' : idList.length > 1 ? `Kopiuj ${idList.length} produkty` : 'Kopiuj produkt'} onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space(4) }}>
        <T v="label" color={t.textMuted}>Wybierz dzień docelowy</T>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: space(3) }}>
          {quick.map((q) => <Chip key={q.key} label={q.label} active={target === q.key} onPress={() => { setTarget(q.key); setMonth(q.key); }} />)}
        </View>
        <View style={[styles.cal, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={styles.monthRow}>
            <Press onPress={() => setMonth(addMonths(month, -1))} hitSlop={8} accessibilityLabel="Poprzedni miesiąc"><Ionicons name="chevron-back" size={20} color={t.textMuted} /></Press>
            <T v="label">{monthTitle(month)}</T>
            <Press onPress={() => setMonth(addMonths(month, 1))} hitSlop={8} accessibilityLabel="Następny miesiąc"><Ionicons name="chevron-forward" size={20} color={t.textMuted} /></Press>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {WEEKDAYS_SHORT.map((w) => <T key={w} v="caption" color={t.textFaint} style={{ width: `${100 / 7}%`, textAlign: 'center' }}>{w}</T>)}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {grid.map(({ key, inMonth }) => (
              <Press key={key} haptic={false} onPress={() => setTarget(key)} style={styles.cell} accessibilityLabel={daySubtitle(key)}>
                <View style={[styles.cellInner, key === target && { backgroundColor: t.text }]}>
                  <T v="label" color={key === target ? t.bg : inMonth ? t.text : t.textFaint}>{fromDayKey(key).getDate()}</T>
                </View>
              </Press>
            ))}
          </View>
        </View>
      </ScrollView>
      <View style={{ padding: space(4), paddingBottom: insets.bottom + space(3) }}>
        <Button title={`Kopiuj do: ${dayTitle(target)}, ${daySubtitle(target)}`} onPress={run} disabled={!fromDay && idList.length === 0 || (fromDay === target)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cal: { marginTop: space(4), borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space(3) },
  monthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space(2), paddingBottom: space(3) },
  cell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  cellInner: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
