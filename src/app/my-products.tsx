import React, { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProductRow } from '../components/Lists';
import { Chip, Divider, Empty, SheetHeader } from '../components/ui';
import { showError } from '../components/actions';
import type { Product } from '../core/types';
import { getRepo } from '../services/database';
import { notifyDataChanged, useDataVersion } from '../state/store';
import { radius, space, useTheme } from '../theme';

export default function MyProducts() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const version = useDataVersion();
  const [tab, setTab] = useState<'own' | 'fav'>('own');
  const [items, setItems] = useState<Product[]>([]);

  useEffect(() => {
    getRepo().then((r) => (tab === 'own' ? r.ownProducts() : r.favoriteProducts())).then(setItems).catch(showError);
  }, [tab, version]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SheetHeader title="Moje produkty" onClose={() => router.back()} />
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: space(4), paddingVertical: space(2) }}>
        <Chip label="Własne" active={tab === 'own'} onPress={() => setTab('own')} />
        <Chip label="Ulubione" active={tab === 'fav'} onPress={() => setTab('fav')} />
      </View>
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: space(4), paddingBottom: insets.bottom + space(6) }}
        ListEmptyComponent={<Empty icon={tab === 'own' ? 'create-outline' : 'heart-outline'} title={tab === 'own' ? 'Brak własnych produktów' : 'Brak ulubionych'} text={tab === 'own' ? 'Produkty dodane ręcznie lub ze zdjęcia tabeli pojawią się tutaj.' : 'Dotknij serca przy produkcie, aby dodać go do ulubionych.'} />}
        renderItem={({ item, index }) => (
          <View style={{ backgroundColor: t.surface, borderTopLeftRadius: index === 0 ? radius.xl : 0, borderTopRightRadius: index === 0 ? radius.xl : 0, borderBottomLeftRadius: index === items.length - 1 ? radius.xl : 0, borderBottomRightRadius: index === items.length - 1 ? radius.xl : 0, overflow: 'hidden' }}>
            {index > 0 ? <Divider /> : null}
            <ProductRow
              product={item}
              onPress={() => router.push({ pathname: '/product-form', params: { id: item.id } })}
              onToggleFavorite={async () => {
                await (await getRepo()).setFavorite(item.id, !item.favorite);
                notifyDataChanged();
              }}
            />
          </View>
        )}
      />
    </View>
  );
}
