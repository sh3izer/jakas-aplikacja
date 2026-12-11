import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { formatNumber, formatNutrient, isFiniteNumber, quantityLabel } from '../core/nutrition';
import type { Entry, Product } from '../core/types';
import { entryNutrients } from '../db/repo';
import { radius, space, useTheme } from '../theme';
import { Divider, Press, StatusBadge, T } from './ui';

function macroLine(p: number | null, c: number | null, f: number | null) {
  const s = (v: number | null) => (isFiniteNumber(v) ? formatNumber(v) : '—');
  return `B ${s(p)} · W ${s(c)} · T ${s(f)}`;
}

export function entryQuantityText(e: Entry): string {
  if (e.servingLabel && e.servingCount != null) {
    const base = quantityLabel(e.unit, e.quantity);
    return `${formatNumber(e.servingCount, 2)} × ${e.servingLabel}${e.unit !== 'portion' ? ` · ${base}` : ''}`;
  }
  return quantityLabel(e.unit, e.quantity);
}

export function EntryRow({ entry, onPress, onLongPress }: { entry: Entry; onPress: () => void; onLongPress: () => void }) {
  const t = useTheme();
  const n = entryNutrients(entry);
  return (
    <Press onPress={onPress} onLongPress={onLongPress} haptic={false} style={styles.row} accessibilityLabel={`${entry.name}, ${entryQuantityText(entry)}, ${formatNutrient('kcal', n.kcal)}. Dotknij, aby edytować. Przytrzymaj, aby zobaczyć opcje.`}>
      <View style={{ flex: 1, paddingRight: space(3) }}>
        <T v="body" numberOfLines={1} style={{ fontWeight: '500' }}>{entry.name}</T>
        <T v="caption" numberOfLines={1} style={{ marginTop: 2 }}>
          {entryQuantityText(entry)}{entry.brand ? ` · ${entry.brand}` : ''}
        </T>
        <T v="caption" color={t.textFaint} style={{ marginTop: 2 }}>{macroLine(n.protein, n.carbs, n.fat)}</T>
      </View>
      <T v="number">{formatNumber(n.kcal ?? 0, 0)}<T v="caption"> kcal</T></T>
    </Press>
  );
}

/** Entries of a day; meal groups get a small header. Animated insert/remove. */
export function EntryList({ entries, onEdit, onActions, onGroupActions }: {
  entries: Entry[];
  onEdit: (e: Entry) => void;
  onActions: (e: Entry) => void;
  onGroupActions: (groupId: string, name: string) => void;
}) {
  const t = useTheme();
  const blocks: { key: string; group?: { id: string; name: string; kcal: number }; items: Entry[] }[] = [];
  for (const e of entries) {
    const last = blocks[blocks.length - 1];
    if (e.groupId && last?.group?.id === e.groupId) last.items.push(e);
    else blocks.push({ key: e.groupId ?? e.id, group: e.groupId ? { id: e.groupId, name: e.groupName ?? 'Posiłek', kcal: 0 } : undefined, items: [e] });
  }
  for (const b of blocks) if (b.group) b.group.kcal = b.items.reduce((s, e) => s + (entryNutrients(e).kcal ?? 0), 0);

  return (
    <View style={[styles.list, { backgroundColor: t.surface, borderColor: t.border }]}>
      {blocks.map((b, bi) => (
        <Animated.View key={b.key} entering={FadeIn.duration(250)} exiting={FadeOut.duration(180)} layout={LinearTransition.duration(220)}>
          {bi > 0 ? <Divider /> : null}
          {b.group ? (
            <Press onPress={() => onGroupActions(b.group!.id, b.group!.name)} style={[styles.groupHead, { backgroundColor: t.surfaceAlt }]} accessibilityLabel={`Posiłek ${b.group.name}, opcje`}>
              <Ionicons name="restaurant-outline" size={14} color={t.textMuted} />
              <T v="label" style={{ flex: 1, marginLeft: 6 }}>{b.group.name}</T>
              <T v="caption">{formatNumber(b.group.kcal, 0)} kcal</T>
              <Ionicons name="ellipsis-horizontal" size={16} color={t.textMuted} style={{ marginLeft: 8 }} />
            </Press>
          ) : null}
          {b.items.map((e, i) => (
            <View key={e.id}>
              {i > 0 ? <Divider /> : null}
              <EntryRow entry={e} onPress={() => onEdit(e)} onLongPress={() => onActions(e)} />
            </View>
          ))}
        </Animated.View>
      ))}
    </View>
  );
}

export function ProductRow({ product, onPress, onToggleFavorite, right }: { product: Product; onPress: () => void; onToggleFavorite?: () => void; right?: React.ReactNode }) {
  const t = useTheme();
  const n = product.nutrients;
  const basis = product.unit === 'portion' ? 'porcja' : `100 ${product.unit}`;
  return (
    <Press onPress={onPress} haptic={false} style={styles.row} accessibilityLabel={`${product.name}${product.brand ? ', ' + product.brand : ''}`}>
      <View style={{ flex: 1, paddingRight: space(3) }}>
        <T v="body" numberOfLines={1} style={{ fontWeight: '500' }}>{product.name}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 3, flexWrap: 'wrap' }}>
          {product.brand ? <T v="caption" numberOfLines={1} style={{ marginRight: 8 }}>{product.brand}</T> : null}
          <StatusBadge status={product.status} />
        </View>
        {isFiniteNumber(n.kcal) ? (
          <T v="caption" color={t.textFaint} style={{ marginTop: 2 }}>{macroLine(n.protein, n.carbs, n.fat)} / {basis}</T>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {isFiniteNumber(n.kcal) ? (
          <>
            <T v="number">{formatNumber(n.kcal, 0)}<T v="caption"> kcal</T></T>
            <T v="caption">{basis}</T>
          </>
        ) : (
          <T v="caption" color={t.warning}>brak danych</T>
        )}
      </View>
      {onToggleFavorite ? (
        <Press onPress={onToggleFavorite} hitSlop={10} style={{ marginLeft: space(3) }} accessibilityLabel={product.favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}>
          <Ionicons name={product.favorite ? 'heart' : 'heart-outline'} size={20} color={product.favorite ? t.accent : t.textFaint} />
        </Press>
      ) : null}
      {right}
    </Press>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), paddingVertical: space(3), minHeight: 64 },
  groupHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), paddingVertical: 8 },
});
