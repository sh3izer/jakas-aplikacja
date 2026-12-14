/**
 * Create / edit a product. Also the review screen for OCR results:
 * fields the OCR was unsure about are highlighted and MUST be confirmed
 * (or corrected) by the user before the product can be saved.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Chip, Field, Notice, Press, SectionTitle, SheetHeader, T } from '../components/ui';
import { alert, confirm, showError } from '../components/actions';
import {
  BasisUnit, NUTRIENT_KEYS, PACKAGE_LABEL, LABEL_PORTION, Serving, isOffServing, NUTRIENT_LABELS, NUTRIENT_UNITS, NutrientKey, Nutrients, defaultReferenceAmount, emptyNutrients,
  formatNumber, parseDecimal, validateReference,
} from '../core/nutrition';
import type { Product } from '../core/types';
import { newId } from '../core/types';
import { getRepo } from '../services/database';
import { recallProduct, takePendingOcr, takePickedBarcode } from '../state/handoff';
import { type ParsedTable, impliedPortionSize } from '../core/ocr/parseNutritionTable';
import { isValidBarcode, normalizeBarcode } from '../core/off';
import { notifyDataChanged } from '../state/store';
import { useSettings } from '../state/settings';
import { isValidGi } from '../core/glycemic';
import { radius, space, useTheme } from '../theme';

type Review = Partial<Record<NutrientKey | 'basis', { reason?: string; confirmed: boolean }>>;

export default function ProductForm() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; barcode?: string; ocr?: string; mode?: string; name?: string }>();
  const [existing, setExisting] = useState<Product | null>(null);
  const [name, setName] = useState(params.name ?? '');
  const [brand, setBrand] = useState('');
  const [barcode, setBarcode] = useState(params.barcode ?? '');
  const [barcodeFromPhoto, setBarcodeFromPhoto] = useState(false);
  // Code picked on the scanner (mode=pick) — read when this screen regains focus.
  useFocusEffect(
    useCallback(() => {
      const picked = takePickedBarcode();
      if (picked) {
        setBarcode(picked);
        setBarcodeFromPhoto(false);
      }
    }, []),
  );
  const [unit, setUnit] = useState<BasisUnit>('g');
  const [values, setValues] = useState<Record<NutrientKey, string>>(() => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, ''])) as Record<NutrientKey, string>);
  const [servingLabel, setServingLabel] = useState('');
  const [servingSize, setServingSize] = useState('');
  const [packageSize, setPackageSize] = useState('');
  const [gi, setGi] = useState('');
  const { settings, update } = useSettings();
  const [review, setReview] = useState<Review>({});
  // Table with both columns: per 100 g/ml or the „porcja” column as one whole dish.
  const [dish, setDish] = useState<{ main: ParsedTable; whole: boolean } | null>(null);
  const [fromOcr, setFromOcr] = useState(false);
  const [ocrRows, setOcrRows] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // After a scan: short result panel; the full form is one tap away.
  const [more, setMore] = useState(false);
  const compact = fromOcr && !existing && !more;

  useEffect(() => {
    (async () => {
      if (params.ocr) {
        const pending = takePendingOcr();
        if (pending) {
          const tb = pending.table;
          setFromOcr(true);
          setOcrRows(tb.rows);
          if (pending.barcode) setBarcode(pending.barcode);
          if (pending.barcodeFromPhoto) setBarcodeFromPhoto(true);
          const whole = !!tb.portionTable && settings.scanWholeDish;
          if (tb.portionTable) setDish({ main: tb, whole });
          applyTable(whole ? tb.portionTable! : tb);
        }
      }
      if (params.id) {
        const p = (await (await getRepo()).getProduct(params.id)) ?? recallProduct(params.id);
        if (p) {
          setExisting(p);
          setName(p.name);
          setBrand(p.brand ?? '');
          setBarcode(p.barcode ?? '');
          setUnit(p.unit);
          const scale = defaultReferenceAmount(p.unit) / p.refAmount;
          setValues(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, p.nutrients[k] == null ? '' : formatNumber(p.nutrients[k]! * scale, 3)])) as Record<NutrientKey, string>);
          const portion = p.servings.find((x) => x.label !== PACKAGE_LABEL && !isOffServing(x.label) && !x.label.startsWith('opakowanie ('));
          const pkg = p.servings.find((x) => x.label === PACKAGE_LABEL || x.label.startsWith('opakowanie ('));
          if (portion) {
            setServingLabel(portion.label);
            setServingSize(formatNumber(portion.size, 1));
          }
          if (pkg) setPackageSize(formatNumber(pkg.size, 1));
          if (p.gi != null) setGi(formatNumber(p.gi, 1));
        }
      }
    })().catch(showError);
    // Only the scan being opened matters; the remembered choice is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id, params.ocr]);

  /** Fills the form from a recognised table (main one or its „porcja” column). */
  function applyTable(tb: ParsedTable) {
    setUnit(tb.basis.unit);
    const v = {} as Record<NutrientKey, string>;
    const r: Review = {};
    for (const k of NUTRIENT_KEYS) {
      const f = tb.fields[k];
      v[k] = f.value == null ? '' : formatNumber(f.value, k === 'salt' ? 3 : 2);
      if (f.status === 'review') r[k] = { reason: f.reason, confirmed: false };
    }
    if (!tb.basis.detected) r.basis = { reason: tb.basis.reason, confirmed: false };
    const perPortion = tb.basis.unit === 'portion';
    setServingLabel(tb.servingSize && !perPortion ? LABEL_PORTION : '');
    setServingSize(tb.servingSize && !perPortion ? formatNumber(tb.servingSize, 1) : '');
    setPackageSize(tb.packageSize && !perPortion ? formatNumber(tb.packageSize, 1) : '');
    setValues(v);
    setReview(r);
  }

  const chooseWhole = (whole: boolean) => {
    if (!dish || dish.whole === whole) return;
    setDish({ ...dish, whole });
    applyTable(whole ? dish.main.portionTable! : dish.main);
    update({ scanWholeDish: whole }).catch(() => {});
  };

  const setValue = (k: NutrientKey) => (s: string) => {
    setValues((v) => ({ ...v, [k]: s }));
    // Editing a flagged field counts as reviewing it.
    if (review[k] && !review[k]!.confirmed) setReview((r) => ({ ...r, [k]: { ...r[k]!, confirmed: true } }));
  };
  const confirmField = (k: NutrientKey | 'basis') => setReview((r) => ({ ...r, [k]: { ...r[k]!, confirmed: true } }));

  const pending = (Object.keys(review) as (NutrientKey | 'basis')[]).filter((k) => !review[k]!.confirmed);
  const refAmount = defaultReferenceAmount(unit);

  const parsed = (): { nutrients: Nutrients; errors: string[] } => {
    const nutrients = emptyNutrients();
    const errors: string[] = [];
    for (const k of NUTRIENT_KEYS) {
      const raw = values[k].trim();
      if (raw === '') continue;
      const n = parseDecimal(raw);
      if (n == null) errors.push(`${NUTRIENT_LABELS[k]}: „${raw}” nie jest poprawną liczbą`);
      else nutrients[k] = n;
    }
    if (!name.trim() && !fromOcr) errors.push('Podaj nazwę produktu');
    if (nutrients.kcal == null) errors.push('Podaj wartość energetyczną (kcal)');
    return { nutrients, errors };
  };

  const save = async () => {
    if (pending.length) {
      alert('Sprawdź oznaczone pola', 'Niektóre wartości odczytane ze zdjęcia są niepewne. Potwierdź je lub popraw przed zapisaniem.');
      return;
    }
    const { nutrients, errors } = parsed();
    if (errors.length) {
      alert('Uzupełnij dane', errors.join('\n'));
      return;
    }
    const size = parseDecimal(servingSize);
    if (servingSize.trim() && (size == null || size <= 0)) {
      alert('Porcja', 'Wielkość porcji musi być liczbą większą od zera.');
      return;
    }
    const pkgSize = parseDecimal(packageSize);
    if (packageSize.trim() && (pkgSize == null || pkgSize <= 0 || pkgSize > 100000)) {
      alert('Całe opakowanie', 'Masa opakowania musi być liczbą większą od zera.');
      return;
    }
    // Kept as is when unchanged (older entries may carry shop-internal codes).
    const unchanged = barcode.trim() === (existing?.barcode ?? '');
    const code = unchanged ? barcode.trim() : barcode.trim() ? normalizeBarcode(barcode) : '';
    if (!unchanged && code && !isValidBarcode(code)) {
      alert('Kod kreskowy', 'Ten kod ma nieprawidłową cyfrę kontrolną. Sprawdź cyfry pod kodem albo zeskanuj go przyciskiem obok pola.');
      return;
    }
    const giValue = parseDecimal(gi);
    if (settings.glycemicLoad && gi.trim() && !isValidGi(giValue)) {
      alert('Indeks glikemiczny', 'IG to liczba od 0 do 100 (glukoza = 100).');
      return;
    }
    const servings: Serving[] = [];
    if (unit !== 'portion') {
      if (size) servings.push({ label: servingLabel.trim() && servingLabel.trim() !== PACKAGE_LABEL ? servingLabel.trim() : 'porcja', size });
      if (pkgSize) servings.push({ label: PACKAGE_LABEL, size: pkgSize });
    }
    const issues = validateReference({ unit, amount: refAmount, nutrients }).filter((i) => !(i.field === 'kcal' && nutrients.kcal == null));
    const doSave = async () => {
      setSaving(true);
      try {
        const now = Date.now();
        const p: Product = {
          id: existing?.id ?? newId(fromOcr ? 'o' : 'u'),
          name: name.trim() || defaultScanName(barcode),
          brand: brand.trim() || null,
          barcode: code || null,
          source: existing?.source ?? (fromOcr ? 'ocr' : 'user'),
          status: 'user',
          unit,
          refAmount,
          nutrients,
          servings,
          sourceUrl: existing?.sourceUrl ?? null,
          verifiedAt: null,
          favorite: existing?.favorite ?? false,
          userModified: !!existing && existing.source !== 'user' && existing.source !== 'ocr',
          lastUsedAt: existing?.lastUsedAt ?? null,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          // Untouched when the option is off, so turning it off never erases saved values.
          gi: settings.glycemicLoad ? (gi.trim() ? giValue : null) : undefined,
        };
        await (await getRepo()).upsertProduct(p);
        notifyDataChanged();
        if (existing) router.back();
        else router.replace({ pathname: '/portion', params: { productId: p.id, mode: params.mode ?? 'day' } });
      } catch (e) {
        showError(e);
      } finally {
        setSaving(false);
      }
    };
    if (issues.length) {
      alert('Wartości wyglądają nietypowo', issues.map((i) => `• ${i.message}`).join('\n'), [
        { text: 'Popraw', style: 'cancel' },
        { text: 'Zapisz mimo to', onPress: doSave },
      ]);
    } else doSave();
  };

  const remove = () =>
    confirm('Usunąć produkt?', 'Zniknie z wyszukiwarki. Historia dni pozostanie bez zmian.', 'Usuń', async () => {
      await (await getRepo()).hideProduct(existing!.id);
      notifyDataChanged();
      router.dismissAll();
    });

  const basisText = unit === 'portion' ? '1 porcję' : `100 ${unit}`;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader title={existing ? 'Edytuj produkt' : fromOcr ? (barcode ? 'Nowy produkt z kodu' : 'Odczytana tabela') : 'Nowy produkt'} onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: space(8) }} keyboardShouldPersistTaps="handled">
        {fromOcr ? (
          <Notice kind={pending.length ? 'warning' : 'info'}>
            {pending.length
              ? `Odczytano tabelę. ${pending.length} ${pending.length === 1 ? 'pole wymaga' : 'pól wymaga'} Twojej weryfikacji — sprawdź z opakowaniem.`
              : 'Sprawdź odczytane wartości z opakowaniem przed zapisaniem.'}
          </Notice>
        ) : null}
        {existing && existing.source !== 'user' && existing.source !== 'ocr' ? (
          <Notice kind="info">Zmienione wartości zostaną zapisane jako Twoje dane (status „Własny”).</Notice>
        ) : null}

        <View style={{ gap: space(3), marginTop: space(4) }}>
          <Field testID="product-name" label={fromOcr ? 'Nazwa (opcjonalnie)' : 'Nazwa'} value={name} onChangeText={setName} placeholder={fromOcr ? defaultScanName(barcode) : 'np. Twaróg półtłusty'} autoFocus={!existing && !fromOcr} />
          {compact && barcode ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Ionicons name="barcode-outline" size={16} color={t.textMuted} />
              <T v="caption" testID="compact-barcode" style={{ marginLeft: 6 }}>Kod {barcode} — po zapisaniu produkt otworzy się od razu po zeskanowaniu</T>
            </View>
          ) : null}
          {compact ? null : <View style={{ flexDirection: 'row', gap: space(3) }}>
            <Field containerStyle={{ flex: 1 }} label="Marka / sieć (opcjonalnie)" value={brand} onChangeText={setBrand} placeholder="—" />
            <Field
              containerStyle={{ flex: 1 }}
              testID="product-barcode"
              label="Kod kreskowy"
              value={barcode}
              onChangeText={(v) => {
                setBarcode(v);
                setBarcodeFromPhoto(false);
              }}
              keyboardType="number-pad"
              placeholder="—"
              right={
                <Press testID="pick-barcode" onPress={() => router.push({ pathname: '/scan', params: { mode: 'pick' } })} accessibilityLabel="Zeskanuj kod kreskowy" hitSlop={8} style={{ marginLeft: 6 }}>
                  <Ionicons name="barcode-outline" size={22} color={t.accent} />
                </Press>
              }
            />
          </View>}
          {barcodeFromPhoto && !compact ? (
            <Notice kind="info">Kod kreskowy odczytano ze zdjęcia (cyfra kontrolna się zgadza). Sprawdź go — po zapisaniu ten produkt znajdzie się od razu po zeskanowaniu kodu.</Notice>
          ) : null}
        </View>

        {dish ? <DishChoice main={dish.main} whole={dish.whole} onChoose={chooseWhole} /> : null}

        {compact && !(review.basis && !review.basis.confirmed) ? null : (
          <>
            <SectionTitle>Wartości podane na</SectionTitle>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['g', 'ml', 'portion'] as BasisUnit[]).map((u) => (
                <Chip key={u} label={u === 'portion' ? '1 porcję' : `100 ${u}`} active={unit === u} onPress={() => { setUnit(u); if (review.basis) confirmField('basis'); }} />
              ))}
            </View>
          </>
        )}
        {review.basis && !review.basis.confirmed ? (
          <ReviewBar reason={review.basis.reason} onConfirm={() => confirmField('basis')} />
        ) : null}

        <SectionTitle>Wartości odżywcze na {basisText}</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          {NUTRIENT_KEYS.map((k) => {
            const r = review[k];
            const flagged = r && !r.confirmed;
            return (
              <View key={k} style={{ marginBottom: space(3) }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                  <T v="label" style={{ flex: 1, paddingLeft: k === 'sugars' ? 12 : 0 }} color={k === 'sugars' ? t.textMuted : t.text}>
                    {NUTRIENT_LABELS[k]}{k === 'kcal' ? ' *' : ''}
                  </T>
                  <Field
                    testID={`nutrient-${k}`}
                    containerStyle={{ width: 140 }}
                    value={values[k]}
                    onChangeText={setValue(k)}
                    keyboardType="decimal-pad"
                    suffix={NUTRIENT_UNITS[k]}
                    placeholder="—"
                    warning={flagged ? ' ' : null}
                    accessibilityLabel={NUTRIENT_LABELS[k]}
                  />
                </View>
                {flagged ? <ReviewBar reason={r!.reason} onConfirm={() => confirmField(k)} /> : null}
                {r && r.confirmed ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                    <Ionicons name="checkmark-circle" size={14} color={t.success} />
                    <T v="caption" color={t.success} style={{ marginLeft: 4 }}>sprawdzone</T>
                  </View>
                ) : null}
              </View>
            );
          })}
          <T v="caption">Puste pole = brak danych (nie zero). * pole wymagane.</T>
        </View>

        {settings.glycemicLoad ? (
          <>
            <SectionTitle>Indeks glikemiczny</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <T v="label" style={{ flex: 1 }}>IG produktu (0–100)</T>
                <Field testID="product-gi" containerStyle={{ width: 140 }} value={gi} onChangeText={setGi} keyboardType="decimal-pad" placeholder="np. 55" accessibilityLabel="Indeks glikemiczny" />
              </View>
              <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>
                Opcjonalnie. Nie ma go na etykietach — wpisz wartość z tabel IG. Z IG i węglowodanów policzę ładunek glikemiczny porcji.
              </T>
            </View>
          </>
        ) : null}

        {unit !== 'portion' ? (
          <>
            <SectionTitle>Całe opakowanie</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <T v="label" style={{ flex: 1 }}>Masa netto opakowania</T>
                <Field testID="package-size" containerStyle={{ width: 140 }} value={packageSize} onChangeText={setPackageSize} keyboardType="decimal-pad" suffix={unit} placeholder="np. 250" accessibilityLabel="Masa netto opakowania" />
              </View>
              <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>
                Opcjonalnie. Wartości są podane na 100 {unit} — wpisz masę całego produktu z opakowania, a przy dodawaniu wybierzesz „{PACKAGE_LABEL}” jednym dotknięciem.
              </T>
            </View>
            {compact ? null : (
              <>
                <SectionTitle>Porcja (opcjonalnie)</SectionTitle>
                <View style={{ flexDirection: 'row', gap: space(3) }}>
                  <Field containerStyle={{ flex: 1 }} label="Nazwa porcji" value={servingLabel} onChangeText={setServingLabel} placeholder="np. kromka" />
                  <Field containerStyle={{ width: 140 }} label="Wielkość" value={servingSize} onChangeText={setServingSize} keyboardType="decimal-pad" suffix={unit} placeholder="—" />
                </View>
              </>
            )}
          </>
        ) : null}

        {compact ? (
          <Button testID="more-options" title="Więcej opcji (marka, kod, porcja, jednostka)" kind="ghost" onPress={() => setMore(true)} style={{ marginTop: space(4) }} />
        ) : null}

        {ocrRows.length && !compact ? (
          <>
            <SectionTitle>Rozpoznany tekst</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              {ocrRows.map((r, i) => <T key={i} v="caption" selectable style={{ marginBottom: 2 }}>{r}</T>)}
            </View>
          </>
        ) : null}

        {existing && (existing.source === 'user' || existing.source === 'ocr') ? (
          <Button title="Usuń produkt" kind="ghost" onPress={remove} style={{ marginTop: space(4) }} />
        ) : null}
      </ScrollView>
      <View style={{ padding: space(4), paddingBottom: insets.bottom + space(3) }}>
        <Button testID="product-save" title={pending.length ? `Do sprawdzenia: ${pending.length}` : fromOcr && !existing ? 'Dalej — wybierz ilość' : 'Zapisz produkt'} onPress={save} loading={saving} kind={pending.length ? 'secondary' : 'primary'} />
      </View>
    </KeyboardAvoidingView>
  );
}

/** Label with both columns: save per 100 g/ml, or the portion column as one whole dish (weight not needed). */
function DishChoice({ main, whole, onChoose }: { main: ParsedTable; whole: boolean; onChoose: (whole: boolean) => void }) {
  const per = `100 ${main.basis.unit === 'ml' ? 'ml' : 'g'}`;
  const size = main.servingSize ?? impliedPortionSize(main);
  const sizeText = size ? `${main.servingSize ? '' : 'ok. '}${formatNumber(size, 0)} ${main.basis.unit === 'ml' ? 'ml' : 'g'}` : null;
  return (
    <>
      <SectionTitle>Tabela ma dwie kolumny — zapisz</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip testID="dish-per100" label={`Na ${per}`} active={!whole} onPress={() => onChoose(false)} />
        <Chip testID="dish-whole" label="Całe danie (porcja)" active={whole} onPress={() => onChoose(true)} />
      </View>
      <T v="caption" testID="dish-hint" style={{ marginTop: 6, lineHeight: 18 }}>
        {whole
          ? `Zapisuję wartości z kolumny porcji — przy dodawaniu wystarczy „1 porcja”, masa nie jest potrzebna.${sizeText ? ` Porcja to ${sizeText}${main.servingSize ? '' : ' (wyliczone z kalorii obu kolumn)'}.` : ''}`
          : `Danie bez podanej masy (np. catering)? Wybierz „Całe danie” — zapiszę wartości z kolumny porcji. Zapamiętam ten wybór przy kolejnych skanach.`}
      </T>
    </>
  );
}

function ReviewBar({ reason, onConfirm }: { reason?: string; onConfirm: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.review, { backgroundColor: t.warningBg }]}>
      <Ionicons name="eye-outline" size={15} color={t.warning} />
      <T v="caption" color={t.warning} style={{ flex: 1, marginLeft: 6 }}>{reason || 'Niepewny odczyt'}</T>
      <Press onPress={onConfirm} style={[styles.confirm, { borderColor: t.warning }]} accessibilityLabel="Potwierdź wartość">
        <T v="caption" color={t.warning}>Potwierdzam</T>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: space(4), borderWidth: StyleSheet.hairlineWidth },
  review: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 6, marginTop: 6 },
  confirm: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, marginLeft: 8 },
});

/** Name used when a scanned product is saved without one (can be renamed later). */
function defaultScanName(barcode: string): string {
  if (barcode.trim()) return `Produkt ${barcode.trim()}`;
  const d = new Date();
  return `Produkt z tabeli ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}
