/**
 * Create / edit a product. Also the screen after a table scan („quick add”):
 * choose whether the values are for the whole dish/package or per 100 g/ml,
 * say how much was eaten and add it straight to the day (or meal) — no
 * second screen. Fields the OCR was unsure about are highlighted and MUST be
 * confirmed (or corrected) before anything is saved.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Chip, Field, Notice, Press, SectionTitle, SheetHeader, T, tap } from '../components/ui';
import { alert, confirm, showError } from '../components/actions';
import {
  BasisUnit, NUTRIENT_KEYS, PACKAGE_LABEL, LABEL_PORTION, Serving, isOffServing, NUTRIENT_LABELS, NUTRIENT_UNITS, NutrientKey, Nutrients, defaultReferenceAmount, emptyNutrients,
  formatNumber, formatNutrient, parseDecimal, scaleNutrients, validateReference,
} from '../core/nutrition';
import type { Product } from '../core/types';
import { newId } from '../core/types';
import { getRepo } from '../services/database';
import { getMealDraft, recallProduct, setMealDraft, takePendingOcr, takePickedBarcode } from '../state/handoff';
import { type ParsedTable, impliedPortionSize } from '../core/ocr/parseNutritionTable';
import { isValidBarcode, normalizeBarcode } from '../core/off';
import { notifyDataChanged, useSelectedDay } from '../state/store';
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
  // The scanned table (its „porcja” column, if any, is in scan.portionTable).
  const [scan, setScan] = useState<ParsedTable | null>(null);
  // Quick add after a scan: how much was eaten (portions, or g/ml per 100).
  const [eat, setEat] = useState('');
  const day = useSelectedDay();
  const [fromOcr, setFromOcr] = useState(false);
  const [ocrRows, setOcrRows] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // After a scan: short result panel; the full form is one tap away.
  const [more, setMore] = useState(false);
  const compact = fromOcr && !existing && !more;
  const quick = fromOcr && !existing;
  const forMeal = params.mode === 'meal';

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
          setScan(tb);
          const whole = tb.basis.unit === 'portion' || (!!tb.portionTable && settings.scanWholeDish);
          applyBasis(tb, whole);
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

  /**
   * Scan result as „whole dish/package” (1 portion) or „per 100 g/ml”. Uses the
   * matching column when the label has it; otherwise only the basis changes and
   * the values stay as read (the screen then asks to check them).
   */
  function applyBasis(tb: ParsedTable, whole: boolean) {
    if (whole) {
      applyTable(tb.basis.unit !== 'portion' && tb.portionTable ? tb.portionTable : tb);
      setUnit('portion');
    } else {
      applyTable(tb);
      setUnit(tb.basis.unit === 'ml' ? 'ml' : 'g');
    }
    setEat(whole ? '1' : tb.packageSize && tb.basis.unit !== 'portion' ? formatNumber(tb.packageSize, 1) : '');
  }

  const chooseWhole = (whole: boolean) => {
    if (!scan || (unit === 'portion') === whole) return;
    applyBasis(scan, whole);
    if (scan.portionTable) update({ scanWholeDish: whole }).catch(() => {});
  };

  const setValue = (k: NutrientKey) => (s: string) => {
    setValues((v) => ({ ...v, [k]: s }));
    // Editing a flagged field counts as reviewing it.
    if (review[k] && !review[k]!.confirmed) setReview((r) => ({ ...r, [k]: { ...r[k]!, confirmed: true } }));
  };
  const confirmField = (k: NutrientKey | 'basis') => setReview((r) => ({ ...r, [k]: { ...r[k]!, confirmed: true } }));

  const pending = (Object.keys(review) as (NutrientKey | 'basis')[]).filter((k) => !review[k]!.confirmed);
  const refAmount = defaultReferenceAmount(unit);
  const eatQty = parseDecimal(eat);
  const eatValid = eatQty != null && eatQty > 0 && eatQty <= (unit === 'portion' ? 100 : 100000);
  const eaten = (() => {
    if (!quick || !eatValid) return null;
    const n = emptyNutrients();
    for (const k of NUTRIENT_KEYS) n[k] = values[k].trim() ? parseDecimal(values[k]) : null;
    return n.kcal == null ? null : scaleNutrients({ unit, amount: refAmount, nutrients: n }, eatQty!);
  })();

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
    if (quick && !eatValid) {
      alert('Ile zjadłeś?', unit === 'portion' ? 'Wpisz liczbę porcji, np. 1 (całe danie) albo 0,5.' : `Wpisz, ile ${unit === 'ml' ? 'ml' : 'gramów'} zjadłeś — np. masę całego opakowania.`);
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
        const repo = await getRepo();
        await repo.upsertProduct(p);
        if (quick) {
          // Straight to the day (or the meal being composed) — no second screen.
          const pkgServing = unit !== 'portion' && pkgSize && eatQty === pkgSize;
          const servingLabelOut = unit === 'portion' ? null : pkgServing ? PACKAGE_LABEL : null;
          const servingCount = pkgServing ? 1 : null;
          if (forMeal) {
            const draft = getMealDraft() ?? { name: '', items: [] };
            setMealDraft({ ...draft, items: [...draft.items, { key: newId('d'), product: p, quantity: eatQty!, servingLabel: servingLabelOut, servingCount }] });
            notifyDataChanged();
            router.dismissTo('/meal-form');
          } else {
            await repo.addEntry({ day, product: p, quantity: eatQty!, servingLabel: servingLabelOut, servingCount });
            notifyDataChanged();
            if (settings.haptics) tap('success');
            router.dismissAll();
          }
          return;
        }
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

  const basisText = unit === 'portion' ? (quick ? 'całe danie' : '1 porcję') : `100 ${unit}`;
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

        {quick && scan ? (
          <BasisChoice
            scan={scan}
            whole={unit === 'portion'}
            onChoose={(w) => {
              chooseWhole(w);
              if (review.basis) confirmField('basis');
            }}
          />
        ) : null}

        {quick ? null : (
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

        {quick ? (
          <EatCard
            unit={unit}
            eat={eat}
            setEat={setEat}
            valid={eatValid}
            packageSize={parseDecimal(packageSize)}
            servingSize={parseDecimal(servingSize)}
            eaten={eaten}
          />
        ) : null}

        {unit !== 'portion' && !compact ? (
          <>
            <SectionTitle>Całe opakowanie</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <T v="label" style={{ flex: 1 }}>Masa netto opakowania</T>
                <Field testID="package-size" containerStyle={{ width: 140 }} value={packageSize} onChangeText={setPackageSize} keyboardType="decimal-pad" suffix={unit} placeholder="np. 250" accessibilityLabel="Masa netto opakowania" />
              </View>
              <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>
                Opcjonalnie. Zapamiętam ją przy produkcie — następnym razem wybierzesz „{PACKAGE_LABEL}” jednym dotknięciem.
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
          <Button testID="more-options" title="Więcej opcji (marka, kod, masa opakowania)" kind="ghost" onPress={() => setMore(true)} style={{ marginTop: space(4) }} />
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
        <Button testID="product-save" title={pending.length ? `Do sprawdzenia: ${pending.length}` : quick ? (forMeal ? 'Dodaj do posiłku' : `Dodaj${eaten?.kcal != null ? ` · ${formatNumber(eaten.kcal, 0)} kcal` : ''}`) : 'Zapisz produkt'} onPress={save} loading={saving} kind={pending.length ? 'secondary' : 'primary'} />
      </View>
    </KeyboardAvoidingView>
  );
}

/** After a scan: are the values for the whole dish/package or per 100 g/ml? */
function BasisChoice({ scan, whole, onChoose }: { scan: ParsedTable; whole: boolean; onChoose: (whole: boolean) => void }) {
  const t = useTheme();
  const u = scan.basis.unit === 'ml' ? 'ml' : 'g';
  const size = scan.servingSize ?? impliedPortionSize(scan);
  const twoColumns = scan.basis.unit !== 'portion' && !!scan.portionTable;
  let hint: string;
  if (whole) {
    hint = twoColumns
      ? `Wartości z kolumny porcji. Masa nie jest potrzebna${size ? ` (porcja to ${scan.servingSize ? '' : 'ok. '}${formatNumber(size, 0)} ${u}${scan.servingSize ? '' : ' — wyliczone z kalorii obu kolumn'})` : ''}.`
      : scan.basis.unit === 'portion'
        ? 'Tabela podaje wartości na porcję — masa nie jest potrzebna.'
        : `Na zdjęciu są wartości na 100 ${u}. Jeśli wybierasz całe danie, wpisz poniżej wartości dla całości.`;
  } else {
    hint = scan.basis.unit === 'portion'
      ? `Na zdjęciu są wartości na porcję. Jeśli wybierasz 100 ${u}, wpisz poniżej wartości na 100 ${u}.`
      : `Podasz niżej, ile ${u === 'ml' ? 'ml' : 'gramów'} zjadłeś.${twoColumns ? ' Danie bez podanej masy? Wybierz „Całe danie”.' : ''}`;
  }
  const mismatch = (whole && scan.basis.unit !== 'portion' && !twoColumns) || (!whole && scan.basis.unit === 'portion');
  return (
    <>
      <SectionTitle>Wartości z tabeli są na</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip testID="basis-whole" label="Całe danie / opakowanie" active={whole} onPress={() => onChoose(true)} />
        <Chip testID="basis-100" label={`100 ${u}`} active={!whole} onPress={() => onChoose(false)} />
      </View>
      <T v="caption" testID="basis-hint" color={mismatch ? t.warning : undefined} style={{ marginTop: 6, lineHeight: 18 }}>{hint}</T>
    </>
  );
}

/** After a scan: how much was eaten, with the resulting kcal and macros. */
function EatCard({ unit, eat, setEat, valid, packageSize, servingSize, eaten }: {
  unit: BasisUnit; eat: string; setEat: (s: string) => void; valid: boolean; packageSize: number | null; servingSize: number | null; eaten: Nutrients | null;
}) {
  const t = useTheme();
  const whole = unit === 'portion';
  const chips: { label: string; value: number }[] = whole
    ? [{ label: 'pół', value: 0.5 }, { label: 'całe', value: 1 }]
    : [
        ...(packageSize && packageSize > 0 ? [{ label: `całe opakowanie (${formatNumber(packageSize, 0)} ${unit})`, value: packageSize }] : []),
        ...(servingSize && servingSize > 0 ? [{ label: `porcja (${formatNumber(servingSize, 0)} ${unit})`, value: servingSize }] : []),
      ];
  return (
    <>
      <SectionTitle>Ile zjadłeś?</SectionTitle>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          <T v="label" style={{ flex: 1 }}>{whole ? 'Porcje (1 = całe danie)' : `Zjedzona ilość`}</T>
          <Field
            testID="eat-amount"
            containerStyle={{ width: 140 }}
            value={eat}
            onChangeText={setEat}
            keyboardType="decimal-pad"
            suffix={whole ? '×' : unit}
            placeholder={whole ? '1' : 'np. 350'}
            warning={eat !== '' && !valid ? ' ' : null}
            accessibilityLabel="Zjedzona ilość"
          />
        </View>
        {chips.length ? (
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: space(3) }}>
            {chips.map((c) => (
              <Chip key={c.label} label={c.label} active={valid && parseDecimal(eat) === c.value} onPress={() => setEat(formatNumber(c.value, 1))} />
            ))}
          </View>
        ) : null}
        {!whole && !chips.length ? (
          <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>Wpisz masę całego produktu z opakowania albo tyle, ile zjadłeś.</T>
        ) : null}
        <T v="label" testID="eat-total" style={{ marginTop: space(3), fontWeight: '600' }}>
          {eaten ? `= ${formatNumber(eaten.kcal ?? 0, 0)} kcal · B ${formatNutrient('protein', eaten.protein)} · W ${formatNutrient('carbs', eaten.carbs)} · T ${formatNutrient('fat', eaten.fat)}` : '= — kcal'}
        </T>
      </View>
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
