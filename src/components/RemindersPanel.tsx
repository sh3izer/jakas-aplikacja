/**
 * "Przypomnienia" tab on the home screen: notification status, today's
 * checklist, all reminders, and goal alerts (protein / kcal below goal).
 */
import React, { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Divider, Empty, Field, Notice, Press, SectionTitle, T, tap } from './ui';
import { showError } from './actions';
import { TimeInput } from './WhenInput';
import { todayKey } from '../core/dates';
import { GOAL_ALERT_LABEL, type GoalAlert, type Reminder, describeRepeat, isExpired, localNow, nextOccurrence, remindersOn } from '../core/reminders';
import { disablePush, enablePush, pushAvailability, pushServerEnabled, testPush } from '../services/push';
import { getReminders, reminderState, toggleDone, updateReminders, useReminders } from '../state/reminders';
import { useSettings } from '../state/settings';
import { space, useTheme } from '../theme';

export function RemindersPanel() {
  const t = useTheme();
  const r = useReminders();
  const today = todayKey();
  const now = localNow(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Warsaw');
  const todays = remindersOn(r.reminders, today);
  const sorted = [...r.reminders].sort((a, b) => {
    const na = nextOccurrence(a, now) ?? '9999';
    const nb = nextOccurrence(b, now) ?? '9999';
    return na === nb ? a.time.localeCompare(b.time) : na.localeCompare(nb);
  });

  if (!r.loaded) return null;

  return (
    <View>
      <PushCard />

      <SectionTitle>Dziś</SectionTitle>
      <Card style={{ padding: 0 }}>
        {todays.length === 0 ? (
          <Empty icon="alarm-outline" title="Nic na dziś" text="Dodaj przypomnienie, np. kreatyna o 20:00 albo trening jutro o 7:00." />
        ) : (
          todays.map((x, i) => {
            const done = r.done[x.id] === today;
            return (
              <View key={x.id}>
                {i > 0 ? <Divider /> : null}
                <Press testID={`done-${x.id}`} onPress={() => toggleDone(x.id).then(() => tap(done ? 'light' : 'success'))} style={{ flexDirection: 'row', alignItems: 'center', padding: space(4) }} accessibilityLabel={`${x.title} — ${done ? 'odznacz' : 'oznacz jako zrobione'}`}>
                  <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={done ? t.success : t.textFaint} />
                  <View style={{ flex: 1, marginLeft: space(3) }}>
                    <T v="heading" color={done ? t.textMuted : t.text} style={done ? { textDecorationLine: 'line-through' } : undefined}>{x.title}</T>
                    {x.note ? <T v="caption">{x.note}</T> : null}
                  </View>
                  <T v="number" color={t.textMuted}>{x.time}</T>
                </Press>
              </View>
            );
          })
        )}
      </Card>
      {todays.length > 0 ? <T v="caption" style={{ marginTop: 6, paddingHorizontal: space(1) }}>Odhaczone przed czasem — powiadomienie nie przyjdzie.</T> : null}

      {r.reminders.length > 0 ? (
        <>
          <SectionTitle>Wszystkie · {r.reminders.length}</SectionTitle>
          <Card style={{ padding: 0 }}>
            {sorted.map((x, i) => (
              <View key={x.id}>
                {i > 0 ? <Divider /> : null}
                <ReminderRow r={x} today={today} expired={isExpired(x, now)} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>Cele dnia</SectionTitle>
      <Card style={{ paddingVertical: space(2) }}>
        {r.goalAlerts.map((g, i) => (
          <View key={g.kind}>
            {i > 0 ? <Divider /> : null}
            <GoalAlertRow g={g} />
          </View>
        ))}
      </Card>
      <T v="caption" style={{ marginTop: 6, paddingHorizontal: space(1), lineHeight: 17 }}>
        Powiadomienie przyjdzie o podanej godzinie tylko wtedy, gdy wpisane dziś jedzenie jest poniżej celu z ustawień.
      </T>
    </View>
  );
}

function ReminderRow({ r, today, expired }: { r: Reminder; today: string; expired: boolean }) {
  const t = useTheme();
  const muted = !r.enabled || expired;
  return (
    <Press testID={`reminder-${r.id}`} onPress={() => router.push({ pathname: '/reminder-form', params: { id: r.id } })} style={{ flexDirection: 'row', alignItems: 'center', padding: space(4) }} accessibilityLabel={`Edytuj: ${r.title}`}>
      <View style={{ flex: 1 }}>
        <T v="heading" color={muted ? t.textMuted : t.text} numberOfLines={1}>{r.title}</T>
        <T v="caption">{describeRepeat(r, today)}{expired ? ' · minęło' : ''}{!r.enabled ? ' · wyłączone' : ''}</T>
      </View>
      <T v="number" color={muted ? t.textFaint : t.text} style={{ marginRight: space(3) }}>{r.time}</T>
      <Switch
        value={r.enabled}
        onValueChange={(enabled) => {
          // act on the latest list — another row may have changed it meanwhile
          const reminders = getReminders().reminders.map((x) => (x.id === r.id ? { ...x, enabled } : x));
          updateReminders({ reminders }).catch(showError);
        }}
        accessibilityLabel={`${r.title} włączone`}
      />
    </Press>
  );
}

function GoalAlertRow({ g }: { g: GoalAlert }) {
  const { settings } = useSettings();
  const goal = g.kind === 'protein' ? `${settings.goals.protein} g` : `${settings.goals.kcal} kcal`;
  const set = (patch: Partial<GoalAlert>) => {
    const list = getReminders().goalAlerts.map((x) => (x.kind === g.kind ? { ...x, ...patch } : x));
    updateReminders({ goalAlerts: list }).catch(showError);
  };
  return (
    <View style={{ paddingVertical: space(2) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <T v="heading">{GOAL_ALERT_LABEL[g.kind]}</T>
          <T v="caption">Cel: {goal}</T>
        </View>
        <Switch testID={`goal-alert-${g.kind}`} value={g.enabled} onValueChange={(enabled) => set({ enabled })} accessibilityLabel={GOAL_ALERT_LABEL[g.kind]} />
      </View>
      {g.enabled ? (
        <View style={{ marginTop: space(2) }}>
          <TimeInput testID={`goal-time-${g.kind}`} label="Sprawdź o godzinie" value={g.time} onChange={(time) => set({ time })} />
        </View>
      ) : null}
    </View>
  );
}

function PushCard() {
  const t = useTheme();
  const r = useReminders();
  const { settings, update } = useSettings();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<null | 'on' | 'test' | 'off'>(null);
  const [server, setServer] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const avail = pushAvailability();

  useEffect(() => {
    if (avail === 'ok') pushServerEnabled().then(setServer);
  }, [avail]);

  if (avail === 'unsupported') {
    return <Notice kind="info">Ta przeglądarka nie obsługuje powiadomień. Przypomnienia widać tylko tutaj.</Notice>;
  }
  if (avail === 'install') {
    return (
      <Card>
        <T v="heading">Włącz powiadomienia</T>
        <T v="label" color={t.textMuted} style={{ marginTop: 6, lineHeight: 20 }}>
          Na iPhonie powiadomienia działają tylko w aplikacji dodanej do ekranu początkowego: w Safari stuknij Udostępnij → „Do ekranu początkowego”, a potem otwórz Kęs z ikony.
        </T>
      </Card>
    );
  }
  if (avail === 'denied') {
    return <Notice>Powiadomienia są zablokowane. Włącz je w Ustawieniach telefonu → Powiadomienia → Kęs.</Notice>;
  }

  const accessCode = settings.aiScanCode.trim();
  const turnOn = async () => {
    const c = accessCode || code.trim();
    if (!c) return;
    setBusy('on');
    setMsg(null);
    try {
      // The permission prompt comes first inside enablePush — still within the tap.
      await enablePush(c, r.deviceId, reminderState);
      if (!accessCode) await update({ aiScanCode: c });
      await updateReminders({ pushOn: true });
      tap('success');
      setMsg('Powiadomienia włączone. Wyślij testowe, żeby sprawdzić.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Nie udało się włączyć powiadomień.');
    } finally {
      setBusy(null);
    }
  };

  if (!r.pushOn) {
    return (
      <Card>
        <T v="heading">Powiadomienia są wyłączone</T>
        <T v="label" color={t.textMuted} style={{ marginTop: 6, lineHeight: 20 }}>
          Przypomnienia przyjdą jako powiadomienie także przy zamkniętej aplikacji. Wysyła je Twój serwer na Netlify — trafiają tam tylko nazwy przypomnień, godziny i dzisiejsze kcal/białko.
        </T>
        {server === false ? <View style={{ marginTop: space(3) }}><Notice>Serwer nie ma ustawionego KES_ACCESS_CODE — bez tego powiadomienia nie zadziałają.</Notice></View> : null}
        {r.syncError ? <View style={{ marginTop: space(3) }}><Notice>{r.syncError}</Notice></View> : null}
        {!accessCode ? (
          <Field containerStyle={{ marginTop: space(3) }} label="Kod dostępu (ten sam co do skanu AI)" value={code} onChangeText={setCode} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="push-code" />
        ) : null}
        <Button testID="push-enable" style={{ marginTop: space(3) }} title="Włącz powiadomienia" icon="notifications-outline" onPress={turnOn} loading={busy === 'on'} disabled={!accessCode && !code.trim()} />
        {msg ? <T v="caption" color={t.warning} style={{ marginTop: space(2) }}>{msg}</T> : null}
      </Card>
    );
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ionicons name="notifications" size={20} color={t.success} />
        <T v="heading" style={{ marginLeft: 8, flex: 1 }}>Powiadomienia włączone</T>
      </View>
      {r.syncError ? <View style={{ marginTop: space(3) }}><Notice>{r.syncError}</Notice></View> : null}
      <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(3) }}>
        <Button
          testID="push-test"
          style={{ flex: 1 }}
          kind="secondary"
          title="Wyślij testowe"
          loading={busy === 'test'}
          onPress={async () => {
            setBusy('test');
            setMsg(null);
            try {
              await testPush(accessCode, r.deviceId);
              setMsg('Wysłane — powinno pojawić się za chwilę.');
            } catch (e) {
              const status = (e as { status?: number }).status;
              if (status === 404 || status === 410) await updateReminders({ pushOn: false }, false);
              setMsg(e instanceof Error ? e.message : 'Nie udało się wysłać.');
            } finally {
              setBusy(null);
            }
          }}
        />
        <Button
          testID="push-disable"
          style={{ flex: 1 }}
          kind="secondary"
          title="Wyłącz"
          loading={busy === 'off'}
          onPress={async () => {
            setBusy('off');
            try {
              await disablePush(accessCode, r.deviceId);
              await updateReminders({ pushOn: false }, false);
              setMsg(null);
            } finally {
              setBusy(null);
            }
          }}
        />
      </View>
      {msg ? <T testID="push-msg" v="caption" style={{ marginTop: space(2) }}>{msg}</T> : null}
      <T v="caption" style={{ marginTop: space(2), lineHeight: 17 }}>
        Dźwięk i wibrację ustawia iPhone (Ustawienia → Powiadomienia → Kęs). Długości wibracji aplikacja internetowa nie zmieni.
      </T>
    </Card>
  );
}
