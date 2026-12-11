/**
 * Photo of a nutrition table → on-device OCR (Apple Vision) → parser →
 * review form. Nothing is saved until the user confirms on the next screen.
 */
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, IconButton, Press, T, tap } from '../components/ui';
import { NUTRIENT_KEYS } from '../core/nutrition';
import { parseNutritionTable } from '../core/ocr/parseNutritionTable';
import { isOcrAvailable, ocrConfidenceThreshold, recognizeText } from '../../modules/nutrition-ocr';
import { setPendingOcr } from '../state/handoff';
import { radius, space, useTheme } from '../theme';

type Phase = { kind: 'camera' } | { kind: 'working' } | { kind: 'failed'; message: string };

export default function Ocr() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ barcode?: string; mode?: string; name?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'camera' });
  const [torch, setTorch] = useState(false);
  const camera = useRef<CameraView>(null);

  const manual = () => router.replace({ pathname: '/product-form', params: { barcode: params.barcode ?? '', mode: params.mode ?? 'day', name: params.name ?? '' } });

  const process = async (uri: string) => {
    setPhase({ kind: 'working' });
    try {
      const lines = await recognizeText(uri);
      if (lines.length === 0) throw new Error('Na zdjęciu nie znaleziono tekstu. Zrób zdjęcie z bliska, prosto i przy dobrym świetle.');
      const table = parseNutritionTable(lines, { lowConfidence: ocrConfidenceThreshold });
      const found = NUTRIENT_KEYS.filter((k) => table.fields[k].value != null).length;
      if (found < 2) throw new Error('Nie rozpoznano tabeli wartości odżywczych. Spróbuj ponownie — tabela powinna wypełniać większość kadru.');
      tap('success');
      setPendingOcr({ table, barcode: params.barcode || undefined });
      router.replace({ pathname: '/product-form', params: { ocr: '1', mode: params.mode ?? 'day', barcode: params.barcode ?? '', name: params.name ?? '' } });
    } catch (e) {
      tap('warning');
      setPhase({ kind: 'failed', message: e instanceof Error ? e.message : 'Błąd rozpoznawania tekstu' });
    }
  };

  const shoot = async () => {
    try {
      const pic = await camera.current?.takePictureAsync({ quality: 1 });
      if (pic?.uri) await process(pic.uri);
    } catch {
      setPhase({ kind: 'failed', message: 'Nie udało się zrobić zdjęcia.' });
    }
  };

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (!res.canceled && res.assets[0]) await process(res.assets[0].uri);
  };

  if (!isOcrAvailable) {
    return (
      <View style={[styles.center, { backgroundColor: t.bg }]}>
        <Ionicons name="construct-outline" size={40} color={t.textMuted} />
        <T v="heading" style={{ marginTop: space(4), textAlign: 'center' }}>OCR niedostępny w tym buildzie</T>
        <T v="label" color={t.textMuted} style={{ textAlign: 'center', marginTop: space(2), lineHeight: 20 }}>
          Rozpoznawanie tabel działa w zainstalowanej aplikacji na iPhonie (build deweloperski lub TestFlight), nie w Expo Go.
        </T>
        <View style={{ alignSelf: 'stretch', gap: space(2), marginTop: space(6) }}>
          <Button title="Wpisz wartości ręcznie" onPress={manual} />
          <Button title="Anuluj" kind="ghost" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: t.bg }]}>
        <Ionicons name="camera-outline" size={44} color={t.textMuted} />
        <T v="heading" style={{ marginTop: space(4), textAlign: 'center' }}>Potrzebny dostęp do aparatu</T>
        <T v="label" color={t.textMuted} style={{ textAlign: 'center', marginTop: space(2), lineHeight: 20 }}>
          Zdjęcie tabeli jest analizowane wyłącznie na telefonie i nie jest nigdzie wysyłane.
        </T>
        <View style={{ alignSelf: 'stretch', gap: space(2), marginTop: space(6) }}>
          {permission.canAskAgain ? <Button title="Zezwól na aparat" onPress={requestPermission} /> : Platform.OS === 'web'
            ? <T v="label" color={t.textMuted} style={{ textAlign: 'center' }}>Zezwól na aparat w Ustawieniach iPhone’a → Safari → Aparat (lub w ustawieniach strony) i otwórz ekran ponownie.</T>
            : <Button title="Otwórz Ustawienia" onPress={() => Linking.openSettings()} />}
          <Button title="Wybierz zdjęcie z galerii" kind="secondary" onPress={pick} />
          <Button title="Anuluj" kind="ghost" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} />
      <View style={[styles.top, { paddingTop: insets.top + space(2) }]}>
        <IconButton icon="close" label="Zamknij" onPress={() => router.back()} bg="rgba(0,0,0,0.45)" color="#fff" />
        <IconButton icon={torch ? 'flash' : 'flash-outline'} label="Latarka" onPress={() => setTorch((x) => !x)} bg="rgba(0,0,0,0.45)" color="#fff" />
      </View>
      <View style={styles.guideWrap} pointerEvents="none">
        <View style={styles.guide} />
        <T v="label" color="#fff" style={{ marginTop: space(4), textAlign: 'center', paddingHorizontal: space(8) }}>
          Sfotografuj tabelę wartości odżywczych — prosto, z bliska, bez odblasków
        </T>
      </View>

      {phase.kind === 'camera' ? (
        <View style={[styles.controls, { paddingBottom: insets.bottom + space(6) }]}>
          <Press onPress={pick} style={styles.side} accessibilityLabel="Wybierz zdjęcie z galerii">
            <Ionicons name="images-outline" size={26} color="#fff" />
          </Press>
          <Press testID="shutter" onPress={shoot} style={styles.shutter} accessibilityLabel="Zrób zdjęcie">
            <View style={styles.shutterInner} />
          </Press>
          <Press onPress={manual} style={styles.side} accessibilityLabel="Wpisz ręcznie">
            <Ionicons name="create-outline" size={26} color="#fff" />
          </Press>
        </View>
      ) : (
        <View style={[styles.sheet, { backgroundColor: t.surface, paddingBottom: insets.bottom + space(4) }]}>
          {phase.kind === 'working' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space(4) }}>
              <ActivityIndicator />
              <T v="label" style={{ marginLeft: space(3) }}>Rozpoznaję wartości…</T>
            </View>
          ) : (
            <>
              <T v="heading">Nie udało się odczytać</T>
              <T v="label" color={t.textMuted} style={{ marginTop: 6, lineHeight: 20 }}>{phase.message}</T>
              <View style={{ gap: space(2), marginTop: space(4) }}>
                <Button title="Zrób zdjęcie ponownie" onPress={() => setPhase({ kind: 'camera' })} />
                <Button title="Wpisz ręcznie" kind="secondary" onPress={manual} />
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space(4) },
  guideWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  guide: { width: '82%', aspectRatio: 0.85, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', borderRadius: radius.lg, borderStyle: 'dashed' },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  side: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space(5) },
});
