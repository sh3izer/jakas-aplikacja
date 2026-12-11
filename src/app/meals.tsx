import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Divider, Empty, Press, SheetHeader, T, tap } from '../components/ui';
import { confirm, showActions, showError } from '../components/actions';
import { dayTitle } from '../core/dates';
import { formatNumber, scaleNutrients, sumNutrients } from '../core/nutrition';
import type { Meal } from '../core/types';
import { productReference } from '../db/repo';
import { getRepo } from '../services/database';
import { setMealDraft } from '../state/handoff';
import { notifyDataChanged, useDataVersion, useSelectedDay } from '../state/store';
import { newId } from '../core/types';
import { radius, space, useTheme } from '../theme';

export function mealTotals(m: Meal) {
  return sumNutrients(m.items.filter((i) => i.product).map((i) => scaleNutrients(productReference(i.product!), i.quantity))).values;
}

export default function Meals() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const day = useSelectedDay();
  const version = useDataVersion();
  const [meals, setMeals] = useState<Meal[]>([]);

  useEffect(() => {
    getRepo().then((r) => r.listMeals()).then(setMeals).catch(showError);
  }, [version]);

  const addToDay = async (m: Meal) => {
    try {
      const res = await (await getRepo()).addMealToDay(m.id, day);
      notifyDataChanged();
      tap('success');
      if (res.skipped.length) showError(new Error(`Pominięto produkty bez danych: ${res.skipped.join(', ')}`), 'Dodano częściowo');
      router.dismissAll();
    } catch (e) {
      showError(e);
    }
  };

  const edit = (m: Meal) => {
    setMealDraft({
      id: m.id,
      name: m.name,
      items: m.items.filter((i) => i.product).map((i) => ({ key: newId('d'), product: i.product!, quantity: i.quantity, servingLabel: i.servingLabel, servingCount: i.servingCount })),
    });
    router.push('/meal-form');
  };

  const actions = (m: Meal) =>
    showActions(m.name, [
      { label: `Dodaj do: ${dayTitle(day)}`, onPress: () => addToDay(m) },
      { label: 'Edytuj', onPress: () => edit(m) },
      { label: 'Usuń', destructive: true, onPress: () => confirm('Usunąć posiłek?', m.name, 'Usuń', async () => {
        await (await getRepo()).deleteMeal(m.id);
        notifyDataChanged();
      }) },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SheetHeader title="Moje posiłki" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: insets.bottom + 100 }}>
        <T v="label" color={t.textMuted} style={{ marginBottom: space(4), lineHeight: 20 }}>
          Posiłek to zestaw produktów (np. „Owsianka”), który dodasz jednym dotknięciem do wybranego dnia.
        </T>
        {meals.length === 0 ? (
          <Empty icon="restaurant-outline" title="Brak posiłków" text="Utwórz pierwszy posiłek z kilku produktów." />
        ) : (
          <View style={[styles.list, { backgroundColor: t.surface, borderColor: t.border }]}>
            {meals.map((m, i) => {
              const tot = mealTotals(m);
              return (
                <View key={m.id}>
                  {i > 0 ? <Divider /> : null}
                  <View style={styles.row}>
                    <Press onPress={() => actions(m)} style={{ flex: 1 }} haptic={false} accessibilityLabel={`${m.name}, opcje`}>
                      <T v="body" style={{ fontWeight: '500' }}>{m.name}</T>
                      <T v="caption" style={{ marginTop: 2 }}>
                        {m.items.length} prod. · {formatNumber(tot.kcal, 0)} kcal · B {formatNumber(tot.protein)} · W {formatNumber(tot.carbs)} · T {formatNumber(tot.fat)}
                      </T>
                    </Press>
                    <Press onPress={() => addToDay(m)} style={[styles.add, { backgroundColor: t.surfaceAlt }]} accessibilityLabel={`Dodaj ${m.name} do dnia`}>
                      <Ionicons name="add" size={22} color={t.text} />
                    </Press>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
      <View style={{ position: 'absolute', left: space(4), right: space(4), bottom: insets.bottom + space(3) }}>
        <Button title="Nowy posiłek" icon="add" onPress={() => { setMealDraft({ name: '', items: [] }); router.push('/meal-form'); }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', padding: space(4) },
  add: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginLeft: space(3) },
});
