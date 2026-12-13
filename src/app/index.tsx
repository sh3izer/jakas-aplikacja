/**
 * Home: day bar, calorie summary, macro bars, list of the day's products.
 * Everything for every day happens here — no separate day screens.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { DayPicker } from '../components/DayPicker';
import { CalorieSummary, MacroBar, MacroBars } from '../components/Summary';
import { EntryList } from '../components/Lists';
import { Card, Empty, IconButton, Press, SectionTitle, T, tap } from '../components/ui';
import { confirm, showActions, showError } from '../components/actions';
import { monthGrid } from '../core/dates';
import { formatNumber, sumNutrients } from '../core/nutrition';
import { GL_LEVEL_LABEL, dailyGlLevel, dailyGlycemicLoad } from '../core/glycemic';
import type { Entry } from '../core/types';
import { entryNutrients } from '../db/repo';
import { getRepo } from '../services/database';
import { useSettings } from '../state/settings';
import { notifyDataChanged, selectDay, useDataVersion, useSelectedDay } from '../state/store';
import { radius, space, useTheme } from '../theme';

export default function Home() {
  const { settings } = useSettings();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const day = useSelectedDay();
  const version = useDataVersion();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [month, setMonth] = useState(day);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.entriesForDay(day))
      .then((e) => alive && setEntries(e))
      .catch(showError);
    return () => {
      alive = false;
    };
  }, [day, version]);

  useEffect(() => {
    const grid = monthGrid(month);
    getRepo()
      .then((r) => r.daysWithEntries(grid[0].key, grid[grid.length - 1].key))
      .then(setMarked)
      .catch(() => {});
  }, [month, version]);

  const sums = useMemo(() => sumNutrients(entries.map(entryNutrients)), [entries]);
  const totals = sums.values;
  const dayGl = useMemo(() => {
    if (!settings.glycemicLoad || entries.length === 0) return null;
    const r = dailyGlycemicLoad(entries.map((e) => ({ gi: e.gi, carbs: entryNutrients(e).carbs })));
    return { ...r, level: dailyGlLevel(r.total) };
  }, [entries, settings.glycemicLoad]);
  const onMonthChange = useCallback((m: string) => setMonth(m), []);

  if (!settings.onboarded) return <Redirect href="/onboarding" />;

  const run = async (fn: () => Promise<unknown>, success = true) => {
    try {
      await fn();
      notifyDataChanged();
      if (success && settings.haptics) tap('success');
    } catch (e) {
      showError(e);
    }
  };

  const entryActions = (e: Entry) =>
    showActions(e.name, [
      { label: 'Zmień ilość', onPress: () => router.push({ pathname: '/portion', params: { entryId: e.id } }) },
      { label: 'Dodaj ponownie', onPress: () => run(async () => (await getRepo()).copyEntries([e.id], day)) },
      { label: 'Kopiuj do innego dnia…', onPress: () => router.push({ pathname: '/copy', params: { ids: e.id } }) },
      ...(e.productId ? [{ label: 'Dodaj do ulubionych', onPress: () => run(async () => (await getRepo()).setFavorite(e.productId!, true)) }] : []),
      { label: 'Usuń', destructive: true, onPress: () => run(async () => (await getRepo()).deleteEntry(e.id), false) },
    ]);

  const groupActions = (groupId: string, name: string) => {
    const ids = entries.filter((e) => e.groupId === groupId).map((e) => e.id);
    showActions(name, [
      { label: 'Kopiuj posiłek do innego dnia…', onPress: () => router.push({ pathname: '/copy', params: { ids: ids.join(',') } }) },
      { label: 'Dodaj ponownie dziś', onPress: () => run(async () => (await getRepo()).copyEntries(ids, day)) },
      { label: 'Usuń cały posiłek', destructive: true, onPress: () => confirm('Usunąć posiłek?', `${name} (${ids.length} produktów)`, 'Usuń', () => run(async () => (await getRepo()).deleteGroup(groupId), false)) },
    ]);
  };

  const sections: Record<string, React.ReactNode> = {
    summary: <CalorieSummary eaten={totals.kcal} goal={settings.goals.kcal} />,
    macros: (
      <MacroBars
        values={{ protein: totals.protein, carbs: totals.carbs, fat: totals.fat, fiber: totals.fiber }}
        missing={sums.missing}
        total={entries.length}
        goals={settings.goals}
        colors={settings.macroColors}
        order={settings.goals.fiber != null ? ['protein', 'carbs', 'fat', 'fiber'] : ['protein', 'carbs', 'fat']}
      />
    ),
    extras: (
      <Card style={{ paddingVertical: space(4) }}>
        <View style={{ flexDirection: 'row', gap: space(4) }}>
          <View style={{ flex: 1 }}><MacroBar label="Cukry" value={totals.sugars} goal={null} color={t.textMuted} last missing={sums.missing.sugars} total={entries.length} /></View>
          <View style={{ flex: 1 }}><MacroBar label="Sól" value={totals.salt} goal={null} color={t.textMuted} last missing={sums.missing.salt} total={entries.length} /></View>
        </View>
        {settings.glycemicLoad && dayGl ? (
          <View testID="day-gl" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space(4) }}>
            <T v="label">Ładunek glikemiczny</T>
            <T v="caption" style={{ flexShrink: 1, textAlign: 'right', marginLeft: space(3) }}>
              <T v="number" style={{ fontSize: 14, color: dayGl.level === 'low' ? t.success : dayGl.level === 'medium' ? t.warning : t.danger }}>
                {dayGl.withoutGi > 0 ? '≥ ' : ''}{formatNumber(dayGl.total, 0)} · {GL_LEVEL_LABEL[dayGl.level]}
              </T>
              {dayGl.withoutGi > 0 ? `  (bez IG: ${dayGl.withoutGi} ${dayGl.withoutGi === 1 ? 'produkt' : 'prod.'})` : ''}
            </T>
          </View>
        ) : null}
      </Card>
    ),
    entries: (
      <View>
        <SectionTitle
          right={entries.length > 0 ? (
            <Press onPress={() => router.push({ pathname: '/copy', params: { fromDay: day } })} hitSlop={8} accessibilityLabel="Kopiuj cały dzień">
              <T v="caption" color={t.accent}>Kopiuj dzień</T>
            </Press>
          ) : undefined}
        >
          Zjedzone · {entries.length}
        </SectionTitle>
        {entries.length === 0 ? (
          <Card style={{ padding: 0 }}>
            <Empty icon="leaf-outline" title="Pusto w tym dniu" text="Dodaj pierwszy produkt — wyszukaj, zeskanuj kod kreskowy albo tabelę wartości." />
          </Card>
        ) : (
          <EntryList entries={entries} onEdit={(e) => router.push({ pathname: '/portion', params: { entryId: e.id } })} onActions={entryActions} onGroupActions={groupActions} />
        )}
      </View>
    ),
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + space(2), paddingHorizontal: space(4), paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        <View style={styles.top}>
          <T v="title" style={{ fontSize: 26 }}>kęs<T v="title" color={t.accent} style={{ fontSize: 26 }}>.</T></T>
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <IconButton icon="restaurant-outline" label="Moje posiłki" onPress={() => router.push('/meals')} />
            <IconButton icon="settings-outline" label="Ustawienia" onPress={() => router.push('/settings')} />
          </View>
        </View>

        <DayPicker day={day} onChange={selectDay} markedDays={marked} onMonthChange={onMonthChange} />

        {settings.sections.filter((s) => s.visible).map((s) => (
          <View key={s.id} style={{ marginTop: s.id === 'entries' ? 0 : space(3) }}>{sections[s.id]}</View>
        ))}
      </ScrollView>

      <View style={[styles.fabRow, { bottom: insets.bottom + space(3) }]} pointerEvents="box-none">
        <Press testID="add-button" onPress={() => router.push('/add')} style={[styles.fab, { backgroundColor: t.text }]} accessibilityLabel="Dodaj produkt">
          <Ionicons name="add" size={24} color={t.bg} />
          <T v="heading" color={t.bg} style={{ marginLeft: 6 }}>Dodaj</T>
        </Press>
        <Press testID="scan-button" onPress={() => router.push('/ocr')} style={[styles.fabSmall, { backgroundColor: t.accent }]} accessibilityLabel="Skan — zdjęcie tabeli i dodanie produktu">
          <Ionicons name="scan-outline" size={24} color={t.accentText} />
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space(3), paddingHorizontal: space(1) },
  fabRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: space(3) },
  fab: { height: 58, paddingHorizontal: space(8), borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  fabSmall: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
});
