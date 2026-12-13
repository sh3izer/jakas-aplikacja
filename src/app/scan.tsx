/**
 * Barcode scanner (EAN-13, EAN-8, UPC-A, UPC-E).
 * Lookup order: local database (works offline) → Open Food Facts.
 * Every failure path offers a way forward: manual entry or label OCR.
 * mode=pick: only returns the scanned code to the product form.
 * In poor light the live scan can struggle — "Zdjęcie kodu" decodes a still
 * photo instead (and, when AI reading is enabled, lets the model read the digits).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, StyleSheet, View } from 'react-native';
import { CameraView, scanFromURLAsync, useCameraPermissions, type BarcodeScanningResult, type BarcodeType } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { alert } from '../components/actions';
import { Button, IconButton, Press, T, tap } from '../components/ui';
import { isValidBarcode, normalizeBarcode } from '../core/off';
import type { Product } from '../core/types';
import { getRepo } from '../services/database';
import { fetchByBarcode, OffError } from '../services/openFoodFacts';
import { aiScanEnabledOnServer, aiScanSupported, scanLabelWithAi } from '../services/labelScan';
import { rememberProduct, setPickedBarcode } from '../state/handoff';
import { useSettings } from '../state/settings';
import { radius, space, useTheme } from '../theme';

type State =
  | { kind: 'scanning' }
  | { kind: 'looking'; code: string }
  | { kind: 'not_found'; code: string }
  | { kind: 'no_data'; code: string; product: Product }
  | { kind: 'error'; code: string; message: string }
  | { kind: 'reading'; ai: boolean }
  | { kind: 'photo_failed'; message: string };

const BARCODE_TYPES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];

export default function Scan() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [state, setState] = useState<State>({ kind: 'scanning' });
  const busy = useRef(false);
  const invalidCount = useRef(0);
  const m = mode === 'meal' ? 'meal' : 'day';
  const pickOnly = mode === 'pick';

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

  const lookup = useCallback(async (code: string) => {
    if (pickOnly) {
      setPickedBarcode(code);
      router.back();
      return;
    }
    setState({ kind: 'looking', code });
    try {
      const repo = await getRepo();
      let p = await repo.getProductByBarcode(code);
      if (!p) {
        p = await fetchByBarcode(code);
        if (p) {
          rememberProduct(p);
          await repo.upsertProduct(p); // cache for offline use
        }
      }
      if (!p) return setState({ kind: 'not_found', code });
      if (p.nutrients.kcal == null) return setState({ kind: 'no_data', code, product: p });
      router.replace({ pathname: '/portion', params: { productId: p.id, mode: m } });
    } catch (e) {
      setState({ kind: 'error', code, message: e instanceof OffError ? e.message : 'Nie udało się wyszukać produktu' });
    }
  }, [m, pickOnly]);

  const onScanned = useCallback((r: BarcodeScanningResult) => {
    if (busy.current) return;
    const code = normalizeBarcode(r.data);
    if (!isValidBarcode(code)) {
      // Misread — keep scanning; after several misses hint the user.
      invalidCount.current++;
      if (invalidCount.current === 8) alert('Nie udało się odczytać kodu', 'Ustaw kod w ramce, zadbaj o światło lub wpisz kod ręcznie.');
      return;
    }
    busy.current = true;
    tap('success');
    lookup(code);
  }, [lookup]);

  const rescan = () => {
    busy.current = false;
    invalidCount.current = 0;
    setState({ kind: 'scanning' });
  };

  const submitCode = (text: string | null | undefined) => {
    if (text == null) return;
    const code = normalizeBarcode(text);
    if (!isValidBarcode(code)) return alert('Nieprawidłowy kod', 'Sprawdź cyfry — suma kontrolna się nie zgadza.');
    busy.current = true;
    lookup(code);
  };

  const fromPhoto = async () => {
    if (busy.current) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (res.canceled || !res.assets[0]) return;
    const uri = res.assets[0].uri;
    busy.current = true;
    setState({ kind: 'reading', ai: false });
    try {
      let code: string | null = null;
      try {
        const found = await scanFromURLAsync(uri, BARCODE_TYPES);
        code = found.map((f) => normalizeBarcode(f.data)).find(isValidBarcode) ?? null;
      } catch {
        code = null; // decoder unavailable or unreadable image — try AI below
      }
      if (!code && useAi) {
        setState({ kind: 'reading', ai: true });
        code = (await scanLabelWithAi(uri, settings.aiScanCode)).barcode;
      }
      if (!code) {
        throw new Error(useAi
          ? 'Nie udało się odczytać kodu ani cyfr pod nim. Zrób zdjęcie z bliska, ostro i przy lepszym świetle albo wpisz cyfry ręcznie.'
          : 'Na zdjęciu nie znaleziono czytelnego kodu. Zrób zdjęcie z bliska (kod na ok. pół szerokości kadru), ostro i bez odblasków albo wpisz cyfry ręcznie.');
      }
      tap('success');
      lookup(code);
    } catch (e) {
      tap('warning');
      setState({ kind: 'photo_failed', message: e instanceof Error ? e.message : 'Nie udało się odczytać zdjęcia' });
    }
  };

  const typeCode = () => {
    if (Platform.OS === 'ios') {
      Alert.prompt('Wpisz kod kreskowy', 'EAN-13 lub EAN-8 (cyfry pod kodem)', submitCode, 'plain-text', '', 'number-pad');
    } else if (Platform.OS === 'web' && typeof window !== 'undefined') {
      submitCode(window.prompt('Wpisz kod kreskowy (EAN-13 lub EAN-8 — cyfry pod kodem)'));
    }
  };

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: t.bg, paddingTop: insets.top }]}>
        <Ionicons name="camera-outline" size={44} color={t.textMuted} />
        <T v="heading" style={{ marginTop: space(4), textAlign: 'center' }}>Potrzebny dostęp do aparatu</T>
        <T v="label" color={t.textMuted} style={{ textAlign: 'center', marginTop: space(2), lineHeight: 20 }}>
          Aparat służy wyłącznie do odczytu kodów kreskowych. Obraz nie jest nigdzie wysyłany.
        </T>
        <View style={{ alignSelf: 'stretch', gap: space(2), marginTop: space(6) }}>
          {permission.canAskAgain ? (
            <Button title="Zezwól na aparat" onPress={requestPermission} />
          ) : (
            Platform.OS === 'web'
            ? <T v="label" color={t.textMuted} style={{ textAlign: 'center' }}>Zezwól na aparat w Ustawieniach iPhone’a → Safari → Aparat (lub w ustawieniach strony) i otwórz ekran ponownie.</T>
            : <Button title="Otwórz Ustawienia" onPress={() => Linking.openSettings()} />
          )}
          <Button title="Anuluj" kind="ghost" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  const scanning = state.kind === 'scanning';
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        onBarcodeScanned={scanning ? onScanned : undefined}
      />
      <View style={[styles.top, { paddingTop: insets.top + space(2) }]}>
        <IconButton icon="close" label="Zamknij" onPress={() => router.back()} bg="rgba(0,0,0,0.45)" color="#fff" />
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          <IconButton icon="keypad-outline" label="Wpisz kod ręcznie" onPress={typeCode} bg="rgba(0,0,0,0.45)" color="#fff" />
          <IconButton icon={torch ? 'flash' : 'flash-outline'} label="Latarka" onPress={() => setTorch((x) => !x)} bg="rgba(0,0,0,0.45)" color="#fff" />
        </View>
      </View>

      <View style={styles.frameWrap} pointerEvents="none">
        <View style={[styles.frame, { borderColor: scanning ? 'rgba(255,255,255,0.9)' : t.accent }]} />
        <T v="label" color="#fff" style={{ marginTop: space(4), opacity: 0.9 }}>
          {scanning ? 'Umieść kod kreskowy w ramce' : ''}
        </T>
      </View>

      {scanning ? (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + space(6) }]}>
          <Press testID="barcode-photo" onPress={fromPhoto} style={styles.photoBtn} accessibilityLabel="Zdjęcie kodu — zrób zdjęcie lub wybierz z galerii">
            <Ionicons name="camera-outline" size={18} color="#111" />
            <T v="label" color="#111" style={{ marginLeft: 8, fontWeight: '600' }}>Zdjęcie kodu</T>
          </Press>
          <T v="caption" color="#fff" style={{ marginTop: space(2), opacity: 0.85, textAlign: 'center', paddingHorizontal: space(6) }}>
            Słabe światło? Zrób zwykłe zdjęcie kodu — odczytam je ze zdjęcia.
          </T>
        </View>
      ) : null}

      {!scanning ? (
        <View style={[styles.sheet, { backgroundColor: t.surface, paddingBottom: insets.bottom + space(4) }]}>
          {state.kind === 'looking' || state.kind === 'reading' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space(4) }}>
              <ActivityIndicator />
              <T v="label" style={{ marginLeft: space(3), flexShrink: 1 }}>
                {state.kind === 'looking' ? `Szukam produktu ${state.code}…` : state.ai ? 'Odczytuję cyfry kodu (AI)…' : 'Szukam kodu na zdjęciu…'}
              </T>
            </View>
          ) : state.kind === 'photo_failed' ? (
            <>
              <T v="heading">Nie odczytano kodu</T>
              <T v="label" color={t.textMuted} style={{ marginTop: 6, lineHeight: 20 }}>{state.message}</T>
              <View style={{ gap: space(2), marginTop: space(4) }}>
                <Button title="Zrób kolejne zdjęcie" icon="camera-outline" onPress={() => {
                  busy.current = false;
                  fromPhoto();
                }} />
                {Platform.OS !== 'android' ? <Button title="Wpisz cyfry ręcznie" kind="secondary" icon="keypad-outline" onPress={() => {
                  busy.current = false;
                  typeCode();
                }} /> : null}
                <Button title="Skanuj na żywo" kind="ghost" onPress={rescan} />
              </View>
            </>
          ) : (
            <>
              <T v="heading">
                {state.kind === 'not_found' ? 'Nie znaleziono produktu' : state.kind === 'no_data' ? 'Brak wartości odżywczych' : 'Nie udało się wyszukać'}
              </T>
              <T v="label" color={t.textMuted} style={{ marginTop: 6, lineHeight: 20 }}>
                {state.kind === 'not_found' && `Kod ${state.code} nie występuje w bazie. Dodaj produkt — zapamiętamy go na przyszłość.`}
                {state.kind === 'no_data' && `${state.product.name}: baza nie zawiera wartości odżywczych. Zeskanuj tabelę z opakowania lub wpisz je ręcznie.`}
                {state.kind === 'error' && `${state.message}. Możesz dodać produkt ręcznie lub zeskanować tabelę (działa offline).`}
              </T>
              <View style={{ gap: space(2), marginTop: space(4) }}>
                <Button title="Zeskanuj tabelę wartości" icon="scan-outline" onPress={() => router.replace({ pathname: '/ocr', params: { barcode: state.code, mode: m, name: state.kind === 'no_data' ? state.product.name : '' } })} />
                <Button title="Wpisz ręcznie" kind="secondary" icon="create-outline" onPress={() => router.replace(state.kind === 'no_data'
                  ? { pathname: '/product-form', params: { id: state.product.id, mode: m } }
                  : { pathname: '/product-form', params: { barcode: state.code, mode: m } })} />
                <View style={{ flexDirection: 'row', gap: space(2) }}>
                  {state.kind === 'error' ? <Button style={{ flex: 1 }} title="Ponów" kind="ghost" onPress={() => lookup(state.code)} /> : null}
                  <Button style={{ flex: 1 }} title="Skanuj ponownie" kind="ghost" onPress={rescan} />
                </View>
              </View>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8) },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space(4) },
  frameWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  frame: { width: '78%', aspectRatio: 1.7, borderWidth: 2.5, borderRadius: radius.lg },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  photoBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: radius.pill, paddingHorizontal: 18, paddingVertical: 12 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space(5) },
});
