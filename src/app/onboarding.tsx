import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { GoalsForm, draftToGoals, goalsToDraft } from '../components/GoalsForm';
import { Button, Notice, T } from '../components/ui';
import { useSettings } from '../state/settings';
import { space, useTheme } from '../theme';

export default function Onboarding() {
  const { settings, update } = useSettings();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(goalsToDraft(settings.goals));
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const g = draftToGoals(draft);
    if (typeof g === 'string') return setError(g);
    await update({ goals: g, onboarded: true });
    router.replace('/');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: space(6), paddingTop: insets.top + space(10), paddingBottom: insets.bottom + space(6) }} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown.duration(500)}>
          <T v="title" style={{ fontSize: 40 }}>kęs<T v="title" color={t.accent} style={{ fontSize: 40 }}>.</T></T>
          <T v="body" color={t.textMuted} style={{ marginTop: space(2), lineHeight: 23 }}>
            Proste liczenie kalorii i makroskładników. Bez reklam, bez ankiet. Ustaw swoje dzienne cele — zmienisz je w każdej chwili w ustawieniach.
          </T>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(120).duration(500)} style={{ marginTop: space(8) }}>
          <GoalsForm draft={draft} onChange={(d) => { setDraft(d); setError(null); }} />
        </Animated.View>
        {error ? <View style={{ marginTop: space(4) }}><Notice>{error}</Notice></View> : null}
        <Animated.View entering={FadeInDown.delay(220).duration(500)} style={{ marginTop: space(8) }}>
          <Button testID="onboarding-save" title="Zaczynamy" onPress={save} />
          <T v="caption" style={{ textAlign: 'center', marginTop: space(4), lineHeight: 18 }}>
            Twoje dane zostają na tym telefonie. Aplikacja nie zbiera danych osobowych i nie zawiera reklam ani trackerów.
          </T>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
