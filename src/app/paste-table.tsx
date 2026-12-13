/**
 * Nutrition table as text — the free, accurate path on iPhone: iOS Live Text
 * ("Skanuj tekst" in this field, or copying text from a photo) recognises the
 * table on the device, the app parses the text. Values go to the same review
 * screen as camera OCR; nothing is saved without confirmation.
 */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, SheetHeader, T, tap, noWebOutline } from '../components/ui';
import { alert } from '../components/actions';
import { NUTRIENT_KEYS } from '../core/nutrition';
import { parsePastedTable } from '../core/ocr/pastedText';
import { setPendingOcr } from '../state/handoff';
import { radius, space, useTheme } from '../theme';

export default function PasteTable() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ barcode?: string; mode?: string; name?: string }>();
  const [text, setText] = useState('');

  const pasteFromClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) setText(clip);
      else alert('Schowek jest pusty', 'Najpierw skopiuj tekst tabeli (np. ze zdjęcia w aplikacji Zdjęcia).');
    } catch {
      alert('Brak dostępu do schowka', 'Przytrzymaj pole tekstowe i wybierz „Wklej”.');
    }
  };

  const submit = () => {
    const table = parsePastedTable(text);
    const found = NUTRIENT_KEYS.filter((k) => table.fields[k].value != null || table.fields[k].status === 'review').length;
    if (found < 2) {
      tap('warning');
      alert('Nie rozpoznano tabeli', 'W tekście nie znaleziono wartości odżywczych. Zeskanuj samą tabelę (nazwy i liczby) i spróbuj ponownie.');
      return;
    }
    tap('success');
    setPendingOcr({ table, barcode: params.barcode || undefined });
    router.replace({ pathname: '/product-form', params: { ocr: '1', mode: params.mode ?? 'day', barcode: params.barcode ?? '', name: params.name ?? '' } });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader title="Wklej tabelę" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(6) }} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Step n={1} title="Skanuj tekst aparatem">
            Stuknij w pole poniżej, a potem jeszcze raz (lub przytrzymaj) i wybierz „Skanuj tekst” (ikona aparatu). Wyceluj w tabelę i stuknij „Wstaw”.
          </Step>
          <Step n={2} title="…albo skopiuj ze zdjęcia">
            W aplikacji Zdjęcia otwórz zdjęcie tabeli, przytrzymaj palec na tekście → „Zaznacz wszystko” → „Kopiuj”, a tutaj „Wklej”.
          </Step>
          <T v="caption" color={t.textMuted} style={{ lineHeight: 18 }}>
            Tekst rozpoznaje iPhone na telefonie (Live Text) — za darmo i bez wysyłania zdjęcia.
          </T>
        </View>

        <TextInput
          testID="paste-input"
          value={text}
          onChangeText={setText}
          multiline
          autoCorrect={false}
          autoCapitalize="none"
          placeholder={'Tu wklej lub zeskanuj tekst tabeli\nnp. „Tłuszcz 6,5 g …”'}
          placeholderTextColor={t.textFaint}
          style={[styles.input, noWebOutline, { backgroundColor: t.surfaceAlt, color: t.text }]}
          accessibilityLabel="Tekst tabeli wartości odżywczych"
        />
        <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(2) }}>
          {Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function' ? (
            <Button style={{ flex: 1 }} title="Wklej" icon="clipboard-outline" kind="secondary" onPress={pasteFromClipboard} />
          ) : null}
          {text ? <Button style={{ flex: 1 }} title="Wyczyść" kind="ghost" onPress={() => setText('')} /> : null}
        </View>
      </ScrollView>
      <View style={{ padding: space(4), paddingBottom: insets.bottom + space(3) }}>
        <Button testID="paste-submit" title="Odczytaj wartości" onPress={submit} disabled={!text.trim()} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', marginBottom: space(3) }}>
      <View style={[styles.badge, { backgroundColor: t.accent }]}>
        <T v="caption" color="#fff">{n}</T>
      </View>
      <View style={{ flex: 1, marginLeft: space(3) }}>
        <T v="label">{title}</T>
        <T v="caption" color={t.textMuted} style={{ marginTop: 2, lineHeight: 18 }}>{children}</T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: space(4), borderWidth: StyleSheet.hairlineWidth, marginBottom: space(4) },
  input: { minHeight: 220, borderRadius: radius.lg, padding: space(4), fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
  badge: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
});
