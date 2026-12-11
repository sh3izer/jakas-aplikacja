import React, { useSyncExternalStore } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Divider, Field, Press, SectionTitle, SheetHeader, T } from '../components/ui';
import { showError } from '../components/actions';
import { formatNumber, quantityLabel, scaleNutrients, sumNutrients } from '../core/nutrition';
import { productReference } from '../db/repo';
import { getRepo } from '../services/database';
import { getMealDraft, setMealDraft, subscribeMealDraft } from '../state/handoff';
import { notifyDataChanged } from '../state/store';
import { radius, space, useTheme } from '../theme';

export default function MealForm() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const draft = useSyncExternalStore(subscribeMealDraft, getMealDraft, getMealDraft) ?? { name: '', items: [] };
  const per = draft.items.map((i) => scaleNutrients(productReference(i.product), i.quantity));
  const tot = sumNutrients(per).values;

  const save = async () => {
    try {
      await (await getRepo()).saveMeal({
        id: draft.id,
        name: draft.name,
        items: draft.items.map((i) => ({ productId: i.product.id, quantity: i.quantity, servingLabel: i.servingLabel, servingCount: i.servingCount })),
      });
      notifyDataChanged();
      setMealDraft(null);
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader title={draft.id ? 'Edytuj posiłek' : 'Nowy posiłek'} onClose={() => { setMealDraft(null); router.back(); }} />
      <ScrollView contentContainerStyle={{ padding: space(4) }} keyboardShouldPersistTaps="handled">
        <Field label="Nazwa" value={draft.name} onChangeText={(name) => setMealDraft({ ...draft, name })} placeholder="np. Owsianka z bananem" />
        <SectionTitle right={<T v="caption">{formatNumber(tot.kcal, 0)} kcal · B {formatNumber(tot.protein)} · W {formatNumber(tot.carbs)} · T {formatNumber(tot.fat)}</T>}>
          Składniki
        </SectionTitle>
        <View style={[styles.list, { backgroundColor: t.surface, borderColor: t.border }]}>
          {draft.items.map((it, i) => (
            <View key={it.key}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <T v="body" numberOfLines={1} style={{ fontWeight: '500' }}>{it.product.name}</T>
                  <T v="caption">{quantityLabel(it.product.unit, it.quantity)} · {formatNumber(per[i].kcal ?? 0, 0)} kcal</T>
                </View>
                <Press onPress={() => setMealDraft({ ...draft, items: draft.items.filter((x) => x.key !== it.key) })} hitSlop={10} accessibilityLabel={`Usuń ${it.product.name}`}>
                  <Ionicons name="remove-circle-outline" size={22} color={t.danger} />
                </Press>
              </View>
            </View>
          ))}
          <Press onPress={() => router.push({ pathname: '/add', params: { mode: 'meal' } })} style={[styles.row, { justifyContent: 'center' }]} accessibilityLabel="Dodaj składnik">
            <Ionicons name="add-circle-outline" size={20} color={t.accent} />
            <T v="label" color={t.accent} style={{ marginLeft: 6 }}>Dodaj składnik</T>
          </Press>
        </View>
      </ScrollView>
      <View style={{ padding: space(4), paddingBottom: insets.bottom + space(3) }}>
        <Button title="Zapisz posiłek" onPress={save} disabled={!draft.name.trim() || draft.items.length === 0} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', padding: space(4), minHeight: 60 },
});
