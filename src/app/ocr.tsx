/**
 * Photo of a nutrition table → recognition → review form. Nothing is saved
 * until the user confirms on the next screen.
 *  - AI reading (PWA, when configured in Settings): server function + vision model;
 *  - otherwise on-device OCR (Apple Vision natively, Tesseract in the PWA).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Platform, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, IconButton, Press, T, tap } from '../components/ui';
import { NUTRIENT_KEYS } from '../core/nutrition';
import { type ParsedTable, parseNutritionTable } from '../core/ocr/parseNutritionTable';
import { tableFromAi } from '../core/ocr/labelAi';
import { isOcrAvailable, ocrConfidenceThreshold, recognizeText } from '../../modules/nutrition-ocr';
import { aiScanEnabledOnServer, aiScanSupported, scanLabelWithAi } from '../services/labelScan';
import { getRepo } from '../services/database';
import { findByBarcode } from '../services/productLookup';
import { useCameraBoost } from '../services/cameraBoost';
import { isValidBarcode, normalizeBarcode } from '../core/off';
import { setPendingOcr } from '../state/handoff';
import { useSettings } from '../state/settings';
import { radius, space, useTheme } from '../theme';

type Phase = { kind: 'camera' } | { kind: 'working'; ai: boolean } | { kind: 'failed'; message: string; uri?: string; canLocal?: boolean };

export default function Ocr() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ barcode?: string; mode?: string; name?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'camera' });
  const [torch, setTorch] = useState(false);
  // Zrobione zdjęcie zostaje na ekranie (zamrożony kadr) — nie trzeba dalej celować w tabelę.
  const [shot, setShot] = useState<string | null>(null);
  // Barcode seen live by the camera: a known product opens at once; an unknown
  // code is kept and attached to the product read from the table photo.
  const [live, setLive] = useState<{ code: string; state: 'looking' | 'missing'; name?: string } | null>(null);
  const handled = useRef<string | null>(null);
  const onBarcode = useCallback((r: BarcodeScanningResult) => {
    const code = normalizeBarcode(r.data);
    if (!isValidBarcode(code) || handled.current === code) return;
    handled.current = code;
    setLive({ code, state: 'looking' });
    findByBarcode(code, { onlineTimeoutMs: 3500 })
      .catch(() => findByBarcode(code, { online: false })) // offline: phone + offline pack only
      .then(({ product }) => {
        if (handled.current !== code) return;
        if (product && product.nutrients.kcal != null) {
          tap('success');
          router.replace({ pathname: '/portion', params: { productId: product.id, mode: params.mode ?? 'day' } });
        } else {
          tap('light');
          setLive({ code, state: 'missing', name: product?.name });
        }
      })
      .catch(() => setLive({ code, state: 'missing' }));
  }, [params.mode]);
  const camera = useRef<CameraView>(null);
  useCameraBoost(!!permission?.granted);

  const manual = () => router.replace({ pathname: '/product-form', params: { barcode: params.barcode ?? '', mode: params.mode ?? 'day', name: params.name ?? '' } });

  const { settings } = useSettings();
  const [aiReady, setAiReady] = useState(false);
  useEffect(() => {
    if (!aiScanSupported || !settings.aiScanCode) return;
    let alive = true;
    aiScanEnabledOnServer().then((ok) => alive && setAiReady(ok));
    return () => {
      alive = false;
    };
  }, [settings.aiScanCode]);
  const useAi = aiScanSupported && !!settings.aiScanCode && aiReady;

  const finish = async (table: ParsedTable) => {
    // Code on the photo of a product already saved on this phone → open it directly.
    if (!params.barcode && !live && table.barcode) {
      const known = await (await getRepo()).getProductByBarcode(table.barcode);
      if (known && known.nutrients.kcal != null) {
        tap('success');
        router.replace({ pathname: '/portion', params: { productId: known.id, mode: params.mode ?? 'day' } });
        return;
      }
    }
    const found = NUTRIENT_KEYS.filter((k) => table.fields[k].value != null || table.fields[k].status === 'review').length;
    if (found < 2) throw new Error('Nie rozpoznano tabeli wartości odżywczych. Spróbuj ponownie — tabela powinna wypełniać większość kadru.');
    tap('success');
    const liveCode = live?.state === 'missing' ? live.code : '';
    const barcode = params.barcode || liveCode || table.barcode || '';
    setPendingOcr({ table, barcode: barcode || undefined, barcodeFromPhoto: !params.barcode && !liveCode && !!table.barcode });
    router.replace({ pathname: '/product-form', params: { ocr: '1', mode: params.mode ?? 'day', barcode, name: params.name || live?.name || table.productName || '' } });
  };

  const processLocal = async (uri: string) => {
    setPhase({ kind: 'working', ai: false });
    try {
      const lines = await recognizeText(uri);
      if (lines.length === 0) throw new Error('Na zdjęciu nie znaleziono tekstu. Zrób zdjęcie z bliska, prosto i przy dobrym świetle.');
      await finish(parseNutritionTable(lines, { lowConfidence: ocrConfidenceThreshold }));
    } catch (e) {
      tap('warning');
      setPhase({ kind: 'failed', message: e instanceof Error ? e.message : 'Błąd rozpoznawania tekstu' });
    }
  };

  const process = async (uri: string) => {
    if (!useAi) return processLocal(uri);
    setPhase({ kind: 'working', ai: true });
    try {
      const label = await scanLabelWithAi(uri, settings.aiScanCode);
      if (!label.is_nutrition_label && !label.barcode) throw new Error('Na zdjęciu nie widać tabeli wartości odżywczych. Spróbuj ponownie — z bliska i bez odblasków.');
      const table = tableFromAi(label);
      if (!label.is_nutrition_label) {
        // Only a barcode: fine if the product is already saved, otherwise the table is needed.
        await finish(table).catch(() => {
          throw new Error(`Kodu ${label.barcode} nie ma jeszcze w Twojej bazie. Zrób zdjęcie tabeli wartości odżywczych (najlepiej razem z kodem) — zapamiętam produkt.`);
        });
        return;
      }
      await finish(table);
    } catch (e) {
      tap('warning');
      setPhase({ kind: 'failed', message: e instanceof Error ? e.message : 'Błąd odczytu', uri, canLocal: isOcrAvailable });
    }
  };

  const shoot = async () => {
    try {
      const pic = await camera.current?.takePictureAsync({ quality: 1 });
      if (pic?.uri) {
        tap('light');
        setShot(pic.uri);
        await process(pic.uri);
      }
    } catch {
      setPhase({ kind: 'failed', message: 'Nie udało się zrobić zdjęcia.' });
    }
  };

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (!res.canceled && res.assets[0]) {
      setShot(res.assets[0].uri);
      await process(res.assets[0].uri);
    }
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
          {useAi
            ? 'Zdjęcie tabeli zostanie wysłane do odczytu przez model AI (Google lub Anthropic) i nie jest przechowywane w aplikacji.'
            : 'Zdjęcie tabeli jest analizowane wyłącznie na telefonie i nie jest nigdzie wysyłane.'}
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
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch && !shot}
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        onBarcodeScanned={!shot && !params.barcode && live?.state !== 'looking' ? onBarcode : undefined}
      />
      {shot ? <Image testID="frozen-shot" source={{ uri: shot }} style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} resizeMode="contain" accessibilityLabel="Zrobione zdjęcie" /> : null}
      <View style={[styles.top, { paddingTop: insets.top + space(2) }]}>
        <IconButton icon="close" label="Zamknij" onPress={() => router.back()} bg="rgba(0,0,0,0.45)" color="#fff" />
        {shot ? null : <IconButton icon={torch ? 'flash' : 'flash-outline'} label="Latarka" onPress={() => setTorch((x) => !x)} bg="rgba(0,0,0,0.45)" color="#fff" />}
      </View>
      {shot ? null : <View style={styles.guideWrap} pointerEvents="box-none">
        <View style={styles.guide} />
        <T v="label" color="#fff" style={{ marginTop: space(4), textAlign: 'center', paddingHorizontal: space(8) }}>
          {live?.state === 'missing'
            ? 'Teraz zrób zdjęcie tabeli wartości — zapamiętam produkt z tym kodem.'
            : 'Pokaż kod kreskowy — znany produkt otworzy się sam. Albo zrób zdjęcie tabeli wartości.'}
        </T>
        {live ? (
          <View testID="live-code" style={[styles.mode, { backgroundColor: 'rgba(255,255,255,0.94)' }]}>
            {live.state === 'looking' ? <ActivityIndicator size="small" /> : <Ionicons name="barcode-outline" size={16} color="#111" />}
            <T v="caption" color="#111" style={{ marginLeft: 6, flexShrink: 1 }}>
              {live.state === 'looking' ? `Kod ${live.code} — sprawdzam bazę…` : `Kod ${live.code}${live.name ? ` (${live.name})` : ''}: brak wartości w bazie`}
            </T>
          </View>
        ) : null}
        {Platform.OS === 'web' ? (
          <View style={styles.mode}>
            <Ionicons name={useAi ? 'sparkles' : 'warning-outline'} size={14} color="#fff" />
            <T v="caption" color="#fff" style={{ marginLeft: 6, flexShrink: 1 }}>
              {useAi ? 'Odczyt AI' : 'Tryb podstawowy — niska dokładność.'}
            </T>
          </View>
        ) : null}
      </View>}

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
              <T v="label" style={{ marginLeft: space(3), flexShrink: 1 }}>{phase.ai ? 'Odczytuję tabelę ze zdjęcia (AI)…' : 'Rozpoznaję wartości ze zdjęcia…'}</T>
            </View>
          ) : (
            <>
              <T v="heading">Nie udało się odczytać</T>
              <T v="label" color={t.textMuted} style={{ marginTop: 6, lineHeight: 20 }}>{phase.message}</T>
              <View style={{ gap: space(2), marginTop: space(4) }}>
                <Button title="Zrób zdjęcie ponownie" onPress={() => {
                  setShot(null);
                  setPhase({ kind: 'camera' });
                }} />
                {phase.uri && phase.canLocal ? (
                  <Button title="Odczytaj na telefonie (mniej dokładnie)" kind="secondary" onPress={() => processLocal(phase.uri!)} />
                ) : null}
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
  guide: { width: '70%', aspectRatio: 0.9, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', borderRadius: radius.lg, borderStyle: 'dashed' },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  side: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff' },
  mode: { flexDirection: 'row', alignItems: 'center', marginTop: space(3), marginHorizontal: space(8), backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space(5) },
});
