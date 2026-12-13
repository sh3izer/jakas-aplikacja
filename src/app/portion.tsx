/**
 * Quantity screen. Used to:
 *  - add a product to the selected day        (productId, mode=day)
 *  - add a product to a meal being composed   (productId, mode=meal)
 *  - edit the quantity of an existing entry   (entryId)
 * Values are recomputed live from the product's reference values.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Chip, Divider, Notice, Press, SheetHeader, StatusBadge, T, tap, noWebOutline } from '../components/ui';
import { confirm, showError } from '../components/actions';
import { dayTitle, daySubtitle } from '../core/dates';
import {
  NUTRIENT_KEYS, NUTRIENT_LABELS, isOffServing, isPackageServing, servingText, Serving, formatNumber, formatNutrient, isFiniteNumber, parseDecimal, scaleNutrients,
} from '../core/nutrition';
import type { Entry, Product } from '../core/types';
import { newId } from '../core/types';
import { productReference } from '../db/repo';
import { getRepo } from '../services/database';
import { getMealDraft, recallProduct, setMealDraft } from '../state/handoff';
import { useSettings } from '../state/settings';
import { GL_LEVEL_LABEL, glycemicLoad, portionGlLevel } from '../core/glycemic';
import { notifyDataChanged, useDataVersion, useSelectedDay } from '../state/store';
import { radius, space, useTheme } from '../theme';

type UnitChoice = { kind: 'base' } | { kind: 'serving'; serving: Serving };

export default function Portion() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { settings } = useSettings();
  const params = useLocalSearchParams<{ productId?: string; entryId?: string; mode?: string; quantity?: string }>();
  const day = useSelectedDay();
  const [product, setProduct] = useState<Product | null>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [unit, setUnit] = useState<UnitChoice>({ kind: 'base' });
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const initialised = useRef(false);
  const version = useDataVersion();
  const editing = !!params.entryId;
  const forMeal = params.mode === 'meal';

  useEffect(() => {
    (async () => {
      const repo = await getRepo();
      if (params.entryId) {
        const e = await repo.getEntry(params.entryId);
        if (!e) return setNotFound(true);
        setEntry(e);
        const p = e.productId ? await repo.getProduct(e.productId) : null;
        // The entry's own snapshot is the reference while editing.
        const snapshot: Product = {
          id: e.productId ?? e.id, name: e.name, brand: e.brand, barcode: null, source: 'user', status: p?.status ?? 'user',
          unit: e.unit, refAmount: e.refAmount, nutrients: e.ref, servings: p && p.unit === e.unit ? p.servings : [],
          sourceUrl: p?.sourceUrl ?? null, verifiedAt: p?.verifiedAt ?? null, favorite: p?.favorite ?? false, userModified: false,
          lastUsedAt: null, createdAt: 0, updatedAt: 0, gi: e.gi ?? null,
        };
        setProduct(snapshot);
        const s = e.servingLabel ? snapshot.servings.find((x) => x.label === e.servingLabel) : undefined;
        if (s && e.servingCount != null) {
          setUnit({ kind: 'serving', serving: s });
          setAmount(formatNumber(e.servingCount, 2));
        } else setAmount(formatNumber(e.quantity, 2));
        return;
      }
      const id = params.productId!;
      const p = (await repo.getProduct(id)) ?? recallProduct(id);
      if (!p) return setNotFound(true);
      setProduct(p);
      if (initialised.current) return; // reload after product edit: keep amount
      initialised.current = true;
      const preset = params.quantity ? parseDecimal(params.quantity) : null;
      if (p.unit === 'portion') setAmount(preset ? formatNumber(preset, 2) : '1');
      else if (!preset && visibleServings(p).length) {
        // Packaged food is usually eaten whole: preselect the whole package.
        setUnit({ kind: 'serving', serving: visibleServings(p)[0] });
        setAmount('1');
      } else setAmount(preset ? formatNumber(preset, 1) : '100');
    })().catch(showError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.entryId, params.productId, params.quantity, params.entryId ? 0 : version]);

  const count = parseDecimal(amount);
  const quantity = count == null ? null : unit.kind === 'serving' ? unit.serving.size * count : count;
  const valid = quantity != null && quantity > 0 && quantity <= 100000;
  const computed = useMemo(() => (product && valid ? scaleNutrients(productReference(product), quantity!) : null), [product, valid, quantity]);
  const hasData = !!product && isFiniteNumber(product.nutrients.kcal);
  const gl = settings.glycemicLoad && computed ? glycemicLoad(product?.gi, computed.carbs) : null;
  const glColor = (lvl: ReturnType<typeof portionGlLevel>) => (lvl === 'low' ? t.success : lvl === 'medium' ? t.warning : t.danger);

  if (notFound) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SheetHeader title="" onClose={() => router.back()} />
        <View style={{ padding: space(4) }}><Notice>Nie znaleziono produktu lub wpisu.</Notice></View>
      </View>
    );
  }
  if (!product) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  const baseLabel = product.unit === 'portion' ? 'porcja' : product.unit;
  const presets = unit.kind === 'serving' || product.unit === 'portion' ? [0.5, 1, 1.5, 2] : [50, 100, 150, 200, 250];

  const submit = async () => {
    if (!valid || !hasData) return;
    setSaving(true);
    try {
      const repo = await getRepo();
      const servingLabel = unit.kind === 'serving' ? unit.serving.label : null;
      const servingCount = unit.kind === 'serving' ? count : null;
      if (editing && entry) {
        await repo.updateEntryQuantity(entry.id, quantity!, servingLabel, servingCount);
        notifyDataChanged();
        if (settings.haptics) tap('success');
        router.back();
        return;
      }
      // Cache network products locally (offline + recents) before use.
      if (!(await repo.getProduct(product.id))) await repo.upsertProduct(product);
      if (forMeal) {
        const draft = getMealDraft() ?? { name: '', items: [] };
        setMealDraft({ ...draft, items: [...draft.items, { key: newId('d'), product, quantity: quantity!, servingLabel, servingCount }] });
        router.dismissTo('/meal-form');
        return;
      }
      await repo.addEntry({ day, product, quantity: quantity!, servingLabel, servingCount });
      notifyDataChanged();
      if (settings.haptics) tap('success');
      router.dismissAll();
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    confirm('Usunąć produkt?', `${product.name} zostanie usunięty z tego dnia.`, 'Usuń', async () => {
      try {
        await (await getRepo()).deleteEntry(entry!.id);
        notifyDataChanged();
        router.back();
      } catch (e) {
        showError(e);
      }
    });

  const toggleFavorite = async () => {
    try {
      const repo = await getRepo();
      if (!(await repo.getProduct(product.id))) await repo.upsertProduct(product);
      await repo.setFavorite(product.id, !product.favorite);
      setProduct({ ...product, favorite: !product.favorite });
      notifyDataChanged();
    } catch (e) {
      showError(e);
    }
  };

  const canEditProduct = !editing;
  const title = editing ? 'Edytuj ilość' : forMeal ? 'Do posiłku' : `${dayTitle(day)}, ${daySubtitle(day)}`;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader
        title={title}
        onClose={() => router.back()}
        closeIcon={editing ? 'close' : 'chevron-back'}
        right={!editing || entry?.productId ? (
          <Press onPress={toggleFavorite} hitSlop={10} accessibilityLabel={product.favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}>
            <Ionicons name={product.favorite ? 'heart' : 'heart-outline'} size={24} color={product.favorite ? t.accent : t.textMuted} />
          </Press>
        ) : undefined}
      />
      <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(6) }} keyboardShouldPersistTaps="handled">
        <T v="title" style={{ fontSize: 24 }}>{product.name}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 10, flexWrap: 'wrap' }}>
          {product.brand ? <T v="label" color={t.textMuted}>{product.brand}</T> : null}
          <StatusBadge status={product.status} />
          {product.verifiedAt ? <T v="caption">sprawdzono {product.verifiedAt}</T> : null}
        </View>

        {!hasData ? (
          <View style={{ marginTop: space(5), gap: space(3) }}>
            <Notice>
              Brak zweryfikowanych wartości odżywczych dla tego produktu. Nie zgadujemy danych — uzupełnij je z opakowania lub oficjalnej tabeli restauracji.
            </Notice>
            <Button title="Uzupełnij wartości" icon="create-outline" kind="secondary" onPress={() => router.push({ pathname: '/product-form', params: { id: product.id } })} />
          </View>
        ) : (
          <>
            {product.status === 'unverified' ? (
              <View style={{ marginTop: space(4) }}><Notice>Dane niezweryfikowane — mogą być niepełne lub nieaktualne.</Notice></View>
            ) : null}

            <View style={[styles.amountCard, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TextInput
                  testID="amount-input"
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  autoFocus={editing}
                  style={[styles.amountInput, noWebOutline, { color: valid ? t.text : t.danger }]}
                  accessibilityLabel="Ilość"
                />
                <T v="heading" color={t.textMuted}>{unit.kind === 'serving' ? `× ${isPackageServing(unit.serving.label) ? 'opakowanie' : unit.serving.label}` : baseLabel}</T>
              </View>
              {unit.kind === 'serving' && valid ? (
                <T v="label" testID="portion-weight" color={t.textMuted} style={{ marginTop: 2, fontWeight: "600" }}>= {formatNumber(quantity!, 1)} {product.unit}</T>
              ) : null}
              {!valid && amount !== '' ? <T v="caption" color={t.danger}>Wpisz liczbę większą od zera (np. 150 lub 1,5)</T> : null}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: space(3) }}>
                {visibleServings(product).map((s) => (
                  <Chip key={s.label} label={servingText(s, product.unit)} active={unit.kind === 'serving' && unit.serving.label === s.label} onPress={() => {
                    setUnit({ kind: 'serving', serving: s });
                    setAmount('1');
                  }} />
                ))}
                {!editing && product.unit !== 'portion' && !product.servings.some((s) => isPackageServing(s.label)) ? (
                  <Chip label="całe opakowanie…" icon="add" active={false} onPress={() => router.push({ pathname: '/product-form', params: { id: product.id } })} />
                ) : null}
                <Chip label={product.unit === 'g' ? 'gramy' : product.unit === 'ml' ? 'mililitry' : 'porcje'} active={unit.kind === 'base'} onPress={() => {
                  if (unit.kind === 'serving' && valid) setAmount(formatNumber(quantity!, 1));
                  setUnit({ kind: 'base' });
                }} />
              </View>
              <View style={{ flexDirection: 'row', gap: 8, paddingTop: space(2), flexWrap: 'wrap' }}>
                {presets.map((v) => (
                  <Press key={v} onPress={() => setAmount(formatNumber(v, 2))} style={[styles.preset, { backgroundColor: t.surfaceAlt }]} accessibilityLabel={`Ustaw ${v}`}>
                    <T v="label" color={t.textMuted}>{formatNumber(v, 2)}</T>
                  </Press>
                ))}
              </View>
            </View>

            <View style={[styles.table, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={styles.kcalRow}>
                <T v="label" color={t.textMuted}>Kalorie</T>
                <T v="title" testID="computed-kcal" style={{ fontVariant: ['tabular-nums'] }}>{computed ? formatNumber(computed.kcal ?? 0, 0) : '—'}<T v="heading" color={t.textMuted}> kcal</T></T>
              </View>
              <Divider />
              {NUTRIENT_KEYS.filter((k) => k !== 'kcal').map((k) => (
                <View key={k} style={styles.nRow}>
                  <T v="label" color={k === 'sugars' ? t.textMuted : t.text} style={k === 'sugars' ? { paddingLeft: 12 } : undefined}>{NUTRIENT_LABELS[k]}</T>
                  <T v="number" style={{ fontSize: 15 }}>{computed ? formatNutrient(k, computed[k]) : '—'}</T>
                </View>
              ))}
              <Divider />
              <T v="caption" style={{ paddingTop: space(3) }}>
                Na {product.unit === 'portion' ? '1 porcję' : `${formatNumber(product.refAmount, 0)} ${product.unit}`}: {formatNutrient('kcal', product.nutrients.kcal)} · B {formatNutrient('protein', product.nutrients.protein)} · W {formatNutrient('carbs', product.nutrients.carbs)} · T {formatNutrient('fat', product.nutrients.fat)}
              </T>
            </View>

            {settings.glycemicLoad ? (
              <View testID="gl-card" style={[styles.table, { backgroundColor: t.surface, borderColor: t.border, marginTop: space(3) }]}>
                {gl != null ? (
                  <>
                    <View style={styles.nRow}>
                      <T v="label">Ładunek glikemiczny</T>
                      <T v="number" testID="gl-value" style={{ fontSize: 15, color: glColor(portionGlLevel(gl)) }}>
                        {formatNumber(gl, 0)} · {GL_LEVEL_LABEL[portionGlLevel(gl)]}
                      </T>
                    </View>
                    <T v="caption" style={{ paddingBottom: space(3) }}>
                      IG {formatNumber(product.gi!, 0)} × {formatNumber(computed!.carbs!, 1)} g węglowodanów ÷ 100. Do 10 niski, 11–19 średni, od 20 wysoki.
                    </T>
                  </>
                ) : (
                  <View style={[styles.nRow, { gap: space(3) }]}>
                    <T v="label" color={t.textMuted} style={{ flex: 1 }}>
                      {product.gi == null ? 'Ładunek glikemiczny: brak IG produktu' : 'Ładunek glikemiczny: brak danych o węglowodanach'}
                    </T>
                    {product.gi == null && !editing && params.productId ? (
                      <Press testID="add-gi" onPress={() => router.push({ pathname: '/product-form', params: { id: product.id } })} hitSlop={8} accessibilityLabel="Dodaj indeks glikemiczny">
                        <T v="label" color={t.accent}>Dodaj IG</T>
                      </Press>
                    ) : null}
                  </View>
                )}
              </View>
            ) : null}
          </>
        )}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(4), marginTop: space(4), paddingHorizontal: space(1) }}>
          {product.sourceUrl ? (
            <Press onPress={() => Linking.openURL(product.sourceUrl!).catch(() => {})} hitSlop={8} accessibilityLabel="Otwórz źródło danych">
              <T v="caption" color={t.accent}>{product.source === 'generic' ? 'Średnie wartości: USDA FoodData Central ↗' : 'Źródło danych ↗'}</T>
            </Press>
          ) : null}
          {canEditProduct && hasData ? (
            <Press onPress={() => router.push({ pathname: '/product-form', params: { id: product.id } })} hitSlop={8} accessibilityLabel="Popraw dane produktu">
              <T v="caption" color={t.accent}>Popraw dane produktu</T>
            </Press>
          ) : null}
        </View>
      </ScrollView>

      {hasData ? (
        <View style={{ padding: space(4), paddingBottom: insets.bottom + space(3), gap: space(2) }}>
          <Button testID="portion-submit" title={editing ? 'Zapisz' : forMeal ? 'Dodaj do posiłku' : `Dodaj · ${computed ? formatNumber(computed.kcal ?? 0, 0) : 0} kcal`} onPress={submit} disabled={!valid} loading={saving} />
          {editing && entry ? (
            <View style={{ flexDirection: 'row', gap: space(2) }}>
              <Button style={{ flex: 1 }} title="Kopiuj…" kind="secondary" icon="copy-outline" onPress={() => router.replace({ pathname: '/copy', params: { ids: entry.id } })} />
              <Button style={{ flex: 1 }} title="Usuń" kind="ghost" icon="trash-outline" onPress={remove} />
            </View>
          ) : null}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  amountCard: { marginTop: space(5), borderRadius: radius.xl, padding: space(4), borderWidth: StyleSheet.hairlineWidth },
  amountInput: { fontSize: 44, fontWeight: '700', letterSpacing: -1, minWidth: 80, marginRight: 10, paddingVertical: 0, fontVariant: ['tabular-nums'] },
  preset: { paddingHorizontal: 12, height: 32, borderRadius: radius.pill, justifyContent: 'center' },
  table: { marginTop: space(3), borderRadius: radius.xl, padding: space(4), borderWidth: StyleSheet.hairlineWidth },
  kcalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: space(3) },
  nRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7 },
});

/** Package first, then the label portion and the user's own portions (legacy OFF suggestions hidden). */
function visibleServings(p: Product) {
  const list = p.servings.filter((s) => !isOffServing(s.label));
  return [...list.filter((s) => isPackageServing(s.label)), ...list.filter((s) => !isPackageServing(s.label))];
}
