/**
 * Add hub: search (local DB incl. fast food + Open Food Facts online),
 * favourites, recents and quick entry points to scanners and custom products.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ProductRow } from '../components/Lists';
import { Divider, Empty, IconName, Press, SectionTitle, SheetHeader, T, noWebOutline } from '../components/ui';
import { showError } from '../components/actions';
import { dayTitle } from '../core/dates';
import type { Product } from '../core/types';
import { getRepo } from '../services/database';
import { searchOff, OffError } from '../services/openFoodFacts';
import { rememberProduct } from '../state/handoff';
import { notifyDataChanged, useDataVersion, useSelectedDay } from '../state/store';
import { radius, space, useTheme } from '../theme';

export default function Add() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const forMeal = mode === 'meal';
  const day = useSelectedDay();
  const version = useDataVersion();
  const [q, setQ] = useState('');
  const [local, setLocal] = useState<Product[]>([]);
  const [onlineResult, setOnlineResult] = useState<{ q: string; items: Product[]; error: string | null } | null>(null);
  const [favorites, setFavorites] = useState<Product[]>([]);
  const [recent, setRecent] = useState<Product[]>([]);
  const reqId = useRef(0);

  useEffect(() => {
    getRepo().then(async (r) => {
      setFavorites(await r.favoriteProducts());
      setRecent(await r.recentProducts(20));
    });
  }, [version]);

  // Local search: instant.
  useEffect(() => {
    let alive = true;
    const h = setTimeout(() => {
      getRepo().then((r) => r.searchProducts(q)).then((res) => alive && setLocal(res)).catch(() => {});
    }, 80);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [q, version]);

  // Online search: debounced, cancellable, errors shown but never blocking.
  // State is set only from async callbacks; idle/loading are derived from the query.
  useEffect(() => {
    const id = ++reqId.current;
    if (q.trim().length < 3) return;
    const h = setTimeout(() => {
      searchOff(q)
        .then((items) => {
          if (id === reqId.current) setOnlineResult({ q, items, error: null });
        })
        .catch((e) => {
          if (id !== reqId.current) return;
          setOnlineResult({ q, items: [], error: e instanceof OffError ? e.message : 'Nie udało się przeszukać Open Food Facts' });
        });
    }, 450);
    return () => clearTimeout(h);
  }, [q]);
  const current = q.trim().length >= 3 && onlineResult?.q === q ? onlineResult : null;
  const onlineState: 'idle' | 'loading' | 'error' | 'done' =
    q.trim().length < 3 ? 'idle' : !current ? 'loading' : current.error ? 'error' : 'done';
  const online = current?.items ?? [];
  const onlineError = current?.error ?? null;

  const open = (p: Product) => {
    Keyboard.dismiss();
    rememberProduct(p);
    router.push({ pathname: '/portion', params: { productId: p.id, mode: forMeal ? 'meal' : 'day' } });
  };

  const toggleFav = async (p: Product) => {
    try {
      const r = await getRepo();
      await r.setFavorite(p.id, !p.favorite);
      notifyDataChanged();
    } catch (e) {
      showError(e);
    }
  };

  const localBarcodes = new Set(local.map((p) => p.barcode).filter(Boolean));
  const onlineOnly = online.filter((p) => !localBarcodes.has(p.barcode));
  const searching = q.trim().length > 0;

  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'barcode-outline', label: 'Kod kreskowy', onPress: () => router.push({ pathname: '/scan', params: { mode: forMeal ? 'meal' : 'day' } }) },
    { icon: 'scan-outline', label: 'Tabela (OCR)', onPress: () => router.push({ pathname: '/ocr', params: { mode: forMeal ? 'meal' : 'day' } }) },
    { icon: 'clipboard-outline', label: 'Wklej tabelę', onPress: () => router.push({ pathname: '/paste-table', params: { mode: forMeal ? 'meal' : 'day' } }) },
    { icon: 'create-outline', label: 'Własny produkt', onPress: () => router.push({ pathname: '/product-form', params: { mode: forMeal ? 'meal' : 'day' } }) },
    ...(!forMeal ? [{ icon: 'restaurant-outline' as IconName, label: 'Posiłki', onPress: () => router.push('/meals') }] : []),
  ];

  type Item = { type: 'header'; title: string; right?: React.ReactNode } | { type: 'product'; p: Product; fav: boolean } | { type: 'note'; node: React.ReactNode };
  const items: Item[] = [];
  if (searching) {
    if (local.length) {
      items.push({ type: 'header', title: 'Na telefonie' });
      local.forEach((p) => items.push({ type: 'product', p, fav: true }));
    }
    if (q.trim().length >= 3) {
      items.push({ type: 'header', title: 'Open Food Facts', right: onlineState === 'loading' ? <ActivityIndicator size="small" /> : undefined });
      if (onlineState === 'error') items.push({ type: 'note', node: <T v="caption" color={t.warning} style={{ padding: space(4) }}>{onlineError}. Wyniki z telefonu działają offline.</T> });
      else if (onlineState === 'done' && onlineOnly.length === 0) items.push({ type: 'note', node: <T v="caption" style={{ padding: space(4) }}>Brak dodatkowych wyników online.</T> });
      onlineOnly.forEach((p) => items.push({ type: 'product', p, fav: false }));
    }
    if (!local.length && onlineState !== 'loading' && (q.trim().length < 3 || onlineState !== 'done' || !onlineOnly.length)) {
      items.push({ type: 'note', node: <Empty icon="search-outline" title="Nie znaleziono" text="Spróbuj innej nazwy, zeskanuj kod lub dodaj własny produkt." /> });
    }
  } else {
    if (favorites.length) {
      items.push({ type: 'header', title: 'Ulubione' });
      favorites.forEach((p) => items.push({ type: 'product', p, fav: true }));
    }
    if (recent.length) {
      items.push({ type: 'header', title: 'Ostatnio używane' });
      recent.filter((p) => !p.favorite).forEach((p) => items.push({ type: 'product', p, fav: true }));
    }
    if (!favorites.length && !recent.length) {
      items.push({ type: 'note', node: <Empty icon="sparkles-outline" title="Zacznij od wyszukania" text="Np. „pierś z kurczaka”, „twaróg”, „Zinger Max”. Ostatnio używane produkty pojawią się tutaj." /> });
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SheetHeader title={forMeal ? 'Składnik posiłku' : `Dodaj · ${dayTitle(day)}`} onClose={() => router.back()} />
      <View style={{ paddingHorizontal: space(4) }}>
        <View style={[styles.search, { backgroundColor: t.surfaceAlt }]}>
          <Ionicons name="search" size={18} color={t.textMuted} />
          <SearchInput value={q} onChange={setQ} />
          {q ? (
            <Press onPress={() => setQ('')} hitSlop={10} accessibilityLabel="Wyczyść">
              <Ionicons name="close-circle" size={18} color={t.textFaint} />
            </Press>
          ) : null}
        </View>
        {!searching ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingVertical: space(3) }} keyboardShouldPersistTaps="handled">
            {actions.map((a) => (
              <Press key={a.label} onPress={a.onPress} style={[styles.action, { backgroundColor: t.surface, borderColor: t.border }]} accessibilityLabel={a.label}>
                <Ionicons name={a.icon} size={22} color={t.accent} />
                <T v="caption" color={t.text} style={{ marginTop: 6 }}>{a.label}</T>
              </Press>
            ))}
          </ScrollView>
        ) : <View style={{ height: space(2) }} />}
      </View>
      <FlatList
        data={items}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: space(4), paddingBottom: insets.bottom + space(6) }}
        keyExtractor={(it, i) => (it.type === 'product' ? `${it.p.id}-${i}` : `${it.type}-${i}`)}
        renderItem={({ item, index }) => {
          if (item.type === 'header') return <SectionTitle right={item.right}>{item.title}</SectionTitle>;
          if (item.type === 'note') return <View>{item.node}</View>;
          const prev = items[index - 1];
          const next = items[index + 1];
          const first = prev?.type !== 'product';
          const last = next?.type !== 'product';
          return (
            <View style={[{ backgroundColor: t.surface, overflow: 'hidden' }, first && styles.first, last && styles.last]}>
              {!first ? <Divider /> : null}
              <ProductRow product={item.p} onPress={() => open(item.p)} onToggleFavorite={item.fav ? () => toggleFav(item.p) : undefined} />
            </View>
          );
        }}
      />
    </View>
  );
}

function SearchInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTheme();
  return (
    <TextInput
      testID="search-input"
      autoFocus
      value={value}
      onChangeText={onChange}
      placeholder="Szukaj produktu lub dania"
      placeholderTextColor={t.textFaint}
      returnKeyType="search"
      autoCorrect={false}
      clearButtonMode="never"
      style={[{ flex: 1, minWidth: 0, color: t.text, fontSize: 17, marginLeft: 8, paddingVertical: 12 }, noWebOutline]}
    />
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, paddingHorizontal: 14 },
  action: { width: 104, height: 78, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  first: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  last: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
});
