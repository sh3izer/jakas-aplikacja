/**
 * New / edit reminder: what, when (time), how often (every day, chosen
 * weekdays, or once on a date — e.g. "tomorrow 7:00 training").
 */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, Field, SectionTitle, SheetHeader, T, tap } from '../components/ui';
import { confirm, showError } from '../components/actions';
import { DateInput, TimeInput } from '../components/WhenInput';
import { todayKey } from '../core/dates';
import { ALL_WEEKDAYS, MAX_NOTE, MAX_TITLE, type Reminder, type Repeat, WEEKDAY_SHORT, type Weekday, addDays, weekdayOf } from '../core/reminders';
import { deleteReminder, getReminders, newReminderId, saveReminder, useReminders } from '../state/reminders';
import { space, useTheme } from '../theme';

const SUGGESTIONS = ['Kreatyna', 'Omega-3', 'Witamina D', 'Magnez', 'Trening', 'Woda'];
type Mode = 'daily' | 'weekdays' | 'once';

export default function ReminderForm() {
  const t = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const { loaded } = useReminders();
  if (!loaded) return <View style={{ flex: 1, backgroundColor: t.bg }} />;
  return <Form existing={params.id ? getReminders().reminders.find((r) => r.id === params.id) : undefined} />;
}

function Form({ existing }: { existing?: Reminder }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const today = todayKey();

  const [title, setTitle] = useState(existing?.title ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [time, setTime] = useState(existing?.time ?? '20:00');
  const [mode, setMode] = useState<Mode>(existing?.repeat.kind ?? 'daily');
  const [days, setDays] = useState<Weekday[]>(existing?.repeat.kind === 'weekdays' ? existing.repeat.days : [weekdayOf(today)]);
  const [date, setDate] = useState(existing?.repeat.kind === 'once' ? existing.repeat.date : addDays(today, 1));
  const [saving, setSaving] = useState(false);

  const toggleDay = (d: Weekday) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort() as Weekday[]));
  const repeat: Repeat = mode === 'daily' ? { kind: 'daily' } : mode === 'weekdays' ? { kind: 'weekdays', days } : { kind: 'once', date };
  const problem = !title.trim() ? 'Wpisz, o czym przypomnieć.' : mode === 'weekdays' && days.length === 0 ? 'Wybierz przynajmniej jeden dzień.' : mode === 'once' && date < today ? 'Ta data już minęła.' : null;

  const save = async () => {
    if (problem) return;
    setSaving(true);
    try {
      const r: Reminder = { id: existing?.id ?? newReminderId(), title: title.trim().slice(0, MAX_TITLE), ...(note.trim() ? { note: note.trim().slice(0, MAX_NOTE) } : {}), time, repeat, enabled: existing?.enabled ?? true };
      await saveReminder(r);
      tap('success');
      router.back();
    } catch (e) {
      showError(e);
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SheetHeader title={existing ? 'Edytuj przypomnienie' : 'Nowe przypomnienie'} onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: space(4), paddingBottom: insets.bottom + space(8) }} keyboardShouldPersistTaps="handled">
        <Field testID="reminder-title" label="Przypomnij o" value={title} onChangeText={setTitle} placeholder="np. Kreatyna" maxLength={MAX_TITLE} autoFocus={!existing} />
        {!existing ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(2) }}>
            {SUGGESTIONS.map((s) => <Chip key={s} label={s} active={title === s} onPress={() => setTitle(s)} />)}
          </View>
        ) : null}
        <Field containerStyle={{ marginTop: space(4) }} testID="reminder-note" label="Notatka (opcjonalnie)" value={note} onChangeText={setNote} placeholder="np. 5 g z wodą" maxLength={MAX_NOTE} />

        <SectionTitle>Kiedy</SectionTitle>
        <TimeInput testID="reminder-time" label="Godzina" value={time} onChange={setTime} />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(4) }}>
          <Chip testID="repeat-daily" label="Codziennie" active={mode === 'daily'} onPress={() => setMode('daily')} />
          <Chip testID="repeat-weekdays" label="W wybrane dni" active={mode === 'weekdays'} onPress={() => setMode('weekdays')} />
          <Chip testID="repeat-once" label="Jednorazowo" active={mode === 'once'} onPress={() => setMode('once')} />
        </View>

        {mode === 'weekdays' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(3) }}>
            {ALL_WEEKDAYS.map((d) => <Chip key={d} testID={`day-${d}`} label={WEEKDAY_SHORT[d]} active={days.includes(d)} onPress={() => toggleDay(d)} />)}
          </View>
        ) : null}

        {mode === 'once' ? (
          <View style={{ marginTop: space(3) }}>
            <View style={{ flexDirection: 'row', gap: space(2), marginBottom: space(3) }}>
              <Chip testID="once-today" label="Dziś" active={date === today} onPress={() => setDate(today)} />
              <Chip testID="once-tomorrow" label="Jutro" active={date === addDays(today, 1)} onPress={() => setDate(addDays(today, 1))} />
            </View>
            <DateInput testID="reminder-date" label="Dzień" value={date} min={today} onChange={setDate} />
          </View>
        ) : null}

        {problem && title ? <T v="caption" color={t.warning} style={{ marginTop: space(3) }}>{problem}</T> : null}
        <Button testID="reminder-save" style={{ marginTop: space(6) }} title="Zapisz przypomnienie" onPress={save} loading={saving} disabled={!!problem} />
        {existing ? (
          <Button
            testID="reminder-delete"
            style={{ marginTop: space(3) }}
            kind="secondary"
            title="Usuń przypomnienie"
            onPress={() => confirm('Usunąć przypomnienie?', existing.title, 'Usuń', () => deleteReminder(existing.id).then(() => router.back()).catch(showError))}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
