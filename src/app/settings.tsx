import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { GoalsForm, draftToGoals, goalsToDraft } from '../components/GoalsForm';
import { MACRO_LABELS } from '../components/Summary';
import { alert, confirm } from '../components/actions';
import { Button, Chip, Divider, Field, Notice, Press, SectionTitle, SheetHeader, T, tap } from '../components/ui';
import { aiScanEnabledOnServer, aiScanProvider, aiScanSupported } from '../services/labelScan';
import { flushDatabase, getRepo } from '../services/database';
import { downloadPack, offPackSupported, packInfo } from '../services/offPack';
import type { PackMeta } from '../core/offPack';
import { catalogUrl, checkFastFoodUpdates } from '../services/fastFoodUpdates';
import { backupSupported, pickBackupFile, reloadApp, saveBackupFile } from '../services/backupFile';
import { todayKey } from '../core/dates';
import { MACRO_PALETTE, MacroKey, SECTION_LABELS, useSettings } from '../state/settings';
import { notifyDataChanged } from '../state/store';
import { radius, space, useTheme } from '../theme';

export default function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { settings, update } = useSettings();
  const [draft, setDraft] = useState(goalsToDraft(settings.goals));
  const [goalError, setGoalError] = useState<string | null>(null);
  const [goalSaved, setGoalSaved] = useState(false);
  const [ffInfo, setFfInfo] = useState<{ version: number | null; date: string | null }>({ version: null, date: null });
  const [checking, setChecking] = useState(false);
  const [aiServer, setAiServer] = useState<boolean | null>(null);
  const [pack, setPack] = useState<{ meta: PackMeta | null; cached: number } | null>(null);
  const [packProgress, setPackProgress] = useState<number | null>(null);
  useEffect(() => {
    if (!offPackSupported) return;
    let alive = true;
    packInfo().then((i) => alive && setPack(i)).catch(() => alive && setPack({ meta: null, cached: 0 }));
    return () => {
      alive = false;
    };
  }, []);
  const getPack = async () => {
    setPackProgress(0);
    try {
      await downloadPack((done, total) => setPackProgress(done / total));
      setPack(await packInfo());
      tap('success');
    } catch (e) {
      alert('Baza offline', e instanceof Error ? e.message : 'Nie udało się pobrać bazy.');
    } finally {
      setPackProgress(null);
    }
  };
  const [aiCode, setAiCode] = useState(settings.aiScanCode);

  useEffect(() => {
    if (!aiScanSupported) return;
    let alive = true;
    aiScanEnabledOnServer(true).then((ok) => alive && setAiServer(ok));
    return () => {
      alive = false;
    };
  }, []);

  const saveAiCode = async () => {
    await update({ aiScanCode: aiCode.trim() });
    tap('success');
    alert(aiCode.trim() ? 'Zapisano kod' : 'Wyłączono odczyt AI', aiCode.trim() ? 'Zrób zdjęcie tabeli, aby sprawdzić odczyt AI.' : 'Tabele będą odczytywane na telefonie (mniej dokładnie).');
  };

  useEffect(() => {
    getRepo().then(async (r) => setFfInfo({ version: await r.getSetting<number>('fastfood.version'), date: await r.getSetting<string>('fastfood.updated_at') }));
  }, [checking]);

  const saveGoals = async () => {
    const g = draftToGoals(draft);
    if (typeof g === 'string') return setGoalError(g);
    await update({ goals: g });
    setGoalSaved(true);
    tap('success');
  };

  const move = (i: number, d: -1 | 1) => {
    const s = [...settings.sections];
    const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j], s[i]];
    update({ sections: s });
  };

  const check = async () => {
    setChecking(true);
    const r = await checkFastFoodUpdates(true);
    setChecking(false);
    if (r.status === 'updated') {
      notifyDataChanged();
      alert('Zaktualizowano bazę', `Wersja ${r.version}: ${r.inserted} nowych, ${r.updated} zmienionych.`);
    } else if (r.status === 'up-to-date') alert('Baza aktualna', `Wersja ${r.version}`);
    else if (r.status === 'error') alert('Nie udało się sprawdzić', r.message);
  };

  const exportBackup = async () => {
    try {
      const data = await (await getRepo()).exportAll();
      await saveBackupFile(JSON.stringify(data), `kes-kopia-${todayKey()}.json`);
    } catch (e) {
      alert('Nie udało się wyeksportować', e instanceof Error ? e.message : String(e));
    }
  };

  const importBackup = async () => {
    const text = await pickBackupFile();
    if (!text) return;
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return alert('Nieprawidłowy plik', 'Wybierz plik kopii zapasowej (.json) z aplikacji Kęs.');
    }
    confirm('Przywrócić kopię?', 'Obecne dane na tym urządzeniu zostaną zastąpione danymi z pliku.', 'Przywróć', async () => {
      try {
        await (await getRepo()).importAll(data);
        await flushDatabase();
        reloadApp();
      } catch (e) {
        alert('Nie udało się przywrócić', e instanceof Error ? e.message : String(e));
      }
    });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader title="Ustawienia" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: insets.bottom + space(10) }} keyboardShouldPersistTaps="handled">
        <SectionTitle>Cele dzienne</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <GoalsForm draft={draft} onChange={(d) => { setDraft(d); setGoalError(null); setGoalSaved(false); }} />
          {goalError ? <View style={{ marginTop: space(3) }}><Notice>{goalError}</Notice></View> : null}
          <Button title={goalSaved ? 'Zapisano ✓' : 'Zapisz cele'} kind={goalSaved ? 'secondary' : 'primary'} onPress={saveGoals} style={{ marginTop: space(4) }} />
        </View>

        <SectionTitle>Wygląd</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Systemowy" icon="phone-portrait-outline" active={settings.theme === 'system'} onPress={() => update({ theme: 'system' })} />
            <Chip label="Jasny" icon="sunny-outline" active={settings.theme === 'light'} onPress={() => update({ theme: 'light' })} />
            <Chip label="Ciemny" icon="moon-outline" active={settings.theme === 'dark'} onPress={() => update({ theme: 'dark' })} />
          </View>
          <T v="label" style={{ marginTop: space(5), marginBottom: space(2) }}>Kolory pasków</T>
          {(['protein', 'carbs', 'fat', 'fiber'] as MacroKey[]).map((k) => (
            <View key={k} style={{ marginBottom: space(3) }}>
              <T v="caption" style={{ marginBottom: 6 }}>{MACRO_LABELS[k]}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {MACRO_PALETTE.map((c) => {
                  const active = settings.macroColors[k] === c;
                  return (
                    <Press key={c} onPress={() => update({ macroColors: { ...settings.macroColors, [k]: c } })} accessibilityLabel={`Kolor ${c} dla ${MACRO_LABELS[k]}`}
                      style={[styles.swatch, { backgroundColor: c, borderColor: active ? t.text : 'transparent' }]}>
                      {active ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
                    </Press>
                  );
                })}
              </View>
            </View>
          ))}
        </View>

        <SectionTitle>Ekran główny</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, paddingVertical: space(2) }]}>
          {settings.sections.map((s, i) => (
            <View key={s.id}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.row}>
                <Switch value={s.visible} onValueChange={(v) => update({ sections: settings.sections.map((x) => (x.id === s.id ? { ...x, visible: v } : x)) })} accessibilityLabel={`Pokaż: ${SECTION_LABELS[s.id]}`} />
                <T v="label" style={{ flex: 1, marginLeft: space(3) }} color={s.visible ? t.text : t.textFaint}>{SECTION_LABELS[s.id]}</T>
                <Press onPress={() => move(i, -1)} disabled={i === 0} hitSlop={6} accessibilityLabel="Przesuń wyżej" style={{ padding: 6 }}>
                  <Ionicons name="chevron-up" size={20} color={t.textMuted} />
                </Press>
                <Press onPress={() => move(i, 1)} disabled={i === settings.sections.length - 1} hitSlop={6} accessibilityLabel="Przesuń niżej" style={{ padding: 6 }}>
                  <Ionicons name="chevron-down" size={20} color={t.textMuted} />
                </Press>
              </View>
            </View>
          ))}
        </View>

        <SectionTitle>Insulinooporność</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, paddingVertical: space(2) }]}>
          <View style={styles.row}>
            <T v="label" style={{ flex: 1 }}>Ładunek glikemiczny (ŁG)</T>
            <Switch testID="gl-switch" value={settings.glycemicLoad} onValueChange={(v) => update({ glycemicLoad: v })} accessibilityLabel="Pokazuj ładunek glikemiczny" />
          </View>
          <T v="caption" color={t.textMuted} style={{ paddingBottom: space(3), lineHeight: 18 }}>
            ŁG = IG × węglowodany w porcji (g) ÷ 100. Porcja: do 10 niski, 11–19 średni, od 20 wysoki; dzień: poniżej 80 niski, powyżej 120 wysoki.
            Indeks glikemiczny (IG) wpisujesz sam przy produkcie, np. z tabel IG — aplikacja go nie zgaduje. To informacja pomocnicza, nie zalecenie medyczne.
          </T>
        </View>

        <SectionTitle>Inne</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, paddingVertical: space(2) }]}>
          <View style={styles.row}>
            <T v="label" style={{ flex: 1 }}>Wibracje (haptyka)</T>
            <Switch value={settings.haptics} onValueChange={(v) => update({ haptics: v })} />
          </View>
          <Divider />
          <Press onPress={() => router.push('/my-products')} style={styles.row} accessibilityLabel="Moje produkty i ulubione">
            <T v="label" style={{ flex: 1 }}>Moje produkty i ulubione</T>
            <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
          </Press>
          <Divider />
          <Press onPress={() => router.push('/meals')} style={styles.row} accessibilityLabel="Moje posiłki">
            <T v="label" style={{ flex: 1 }}>Moje posiłki</T>
            <Ionicons name="chevron-forward" size={18} color={t.textMuted} />
          </Press>
        </View>

        {aiScanSupported ? (
          <>
            <SectionTitle>Odczyt tabel przez AI</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons
                  name={aiServer ? (settings.aiScanCode ? 'checkmark-circle' : 'key-outline') : 'alert-circle-outline'}
                  size={18}
                  color={aiServer ? (settings.aiScanCode ? t.success : t.textMuted) : t.warning}
                />
                <T v="label" style={{ marginLeft: 6, flex: 1 }}>
                  {aiServer == null ? 'Sprawdzam serwer…'
                    : !aiServer ? 'Serwer nie ma skonfigurowanego klucza AI'
                    : settings.aiScanCode ? `Włączony${aiScanProvider() ? ` · ${aiScanProvider() === 'gemini' ? 'Google Gemini' : 'Anthropic Claude'}` : ''}` : 'Serwer gotowy — wpisz kod dostępu'}
                </T>
              </View>
              <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>
                Znacznie dokładniejszy niż odczyt na telefonie. Zdjęcie tabeli jest wysyłane przez Twój serwer (Netlify) do modelu AI — Google Gemini (darmowy) lub Anthropic Claude, zależnie od konfiguracji — i nie jest przechowywane w aplikacji ani na serwerze. W darmowym planie Gemini Google może wykorzystywać przesłane zdjęcia do ulepszania swoich usług. Odczytane wartości zawsze sprawdzasz przed zapisaniem.
                {aiServer === false ? ' Konfiguracja: zmienne GEMINI_API_KEY (darmowy) lub ANTHROPIC_API_KEY oraz KES_ACCESS_CODE w Netlify (instrukcja w README).' : ''}
              </T>
              <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(3), alignItems: 'flex-end' }}>
                <Field containerStyle={{ flex: 1 }} label="Kod dostępu" value={aiCode} onChangeText={setAiCode} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="KES_ACCESS_CODE" />
                <Button title="Zapisz" kind="secondary" onPress={saveAiCode} disabled={aiCode.trim() === settings.aiScanCode} />
              </View>
            </View>
          </>
        ) : null}

        {backupSupported ? (
          <>
            <SectionTitle>Kopia zapasowa</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <T v="caption" style={{ lineHeight: 18 }}>
                Dane są tylko na tym telefonie. Usunięcie ikony aplikacji z ekranu początkowego usuwa też dane — rób co jakiś czas kopię (np. do Plików / iCloud Drive).
              </T>
              <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(4) }}>
                <Button style={{ flex: 1 }} title="Eksportuj" icon="share-outline" kind="secondary" onPress={exportBackup} />
                <Button style={{ flex: 1 }} title="Przywróć" icon="download-outline" kind="secondary" onPress={importBackup} />
              </View>
            </View>
          </>
        ) : null}

        {offPackSupported ? (
          <>
            <SectionTitle>Baza produktów (kody kreskowe)</SectionTitle>
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <T v="label" testID="pack-status">
                {pack == null ? 'Sprawdzam…' : pack.meta
                  ? `${pack.meta.count.toLocaleString('pl-PL')} produktów · ${pack.meta.updatedAt.slice(0, 10)}`
                  : 'Baza jeszcze nie została zbudowana na serwerze'}
              </T>
              {pack?.meta ? (
                <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>
                  {pack.cached >= pack.meta.shards
                    ? 'Pobrana na telefon — kody działają bez internetu.'
                    : 'Kody są wyszukiwane w tej bazie (małe części pobierane w razie potrzeby). Pobierz całość, żeby skanowanie działało też bez internetu.'}
                  {' '}Produkty sprzedawane w Polsce z Open Food Facts, aktualizowane co miesiąc.
                </T>
              ) : null}
              {pack?.meta && pack.cached < pack.meta.shards ? (
                <Button
                  testID="pack-download"
                  title={packProgress != null ? `Pobieram… ${Math.round(packProgress * 100)}%` : 'Pobierz na telefon (offline)'}
                  kind="secondary"
                  loading={packProgress != null}
                  onPress={getPack}
                  style={{ marginTop: space(4) }}
                />
              ) : null}
              <T v="caption" color={t.textFaint} style={{ marginTop: space(3), lineHeight: 16 }}>
                Dane: © współtwórcy Open Food Facts, licencja ODbL. Wartości wpisują użytkownicy — przy wątpliwościach porównaj z etykietą.
              </T>
            </View>
          </>
        ) : null}

        <SectionTitle>Baza fast food (Polska)</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <T v="label">Wersja {ffInfo.version ?? '—'}{ffInfo.date ? ` · ${ffInfo.date}` : ''}</T>
          <T v="caption" style={{ marginTop: 6, lineHeight: 18 }}>
            Pozycje oznaczone „Niezweryfikowane” nie mają jeszcze wartości potwierdzonych z oficjalnego źródła sieci — możesz uzupełnić je sam z tabeli restauracji.
          </T>
          {catalogUrl() ? (
            <Button title="Sprawdź aktualizacje" kind="secondary" loading={checking} onPress={check} style={{ marginTop: space(4) }} />
          ) : (
            <T v="caption" color={t.textFaint} style={{ marginTop: space(3) }}>Zdalne aktualizacje wyłączone (brak adresu katalogu w konfiguracji).</T>
          )}
        </View>

        <SectionTitle>Prywatność</SectionTitle>
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <T v="caption" style={{ lineHeight: 18 }}>
            Wszystkie dane (historia, produkty, cele) są przechowywane wyłącznie na tym urządzeniu. Brak reklam, analityki i trackerów. Do internetu wysyłane są jedynie zapytania o produkty do Open Food Facts (nazwa lub kod kreskowy). Zdjęcia tabel są analizowane na telefonie, a przy włączonym odczycie AI — wysyłane jednorazowo do modelu AI (Google lub Anthropic).
          </T>
        </View>
        <T v="caption" color={t.textFaint} style={{ textAlign: 'center', marginTop: space(6) }}>
          Kęs {Constants.expoConfig?.version ?? ''} · dane produktów: Open Food Facts (ODbL)
        </T>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: space(4), borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space(2), minHeight: 48 },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
});
