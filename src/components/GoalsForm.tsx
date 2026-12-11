import React, { useState } from 'react';
import { View } from 'react-native';
import { formatNumber, parseDecimal } from '../core/nutrition';
import type { Goals } from '../state/settings';
import { space, useTheme } from '../theme';
import { Field, T } from './ui';

export interface GoalsDraft {
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
}

export const goalsToDraft = (g: Goals): GoalsDraft => ({
  kcal: String(g.kcal),
  protein: String(g.protein),
  carbs: String(g.carbs),
  fat: String(g.fat),
  fiber: g.fiber == null ? '' : String(g.fiber),
});

/** Returns validated goals or an error message. Fiber is optional. */
export function draftToGoals(d: GoalsDraft): Goals | string {
  const kcal = parseDecimal(d.kcal);
  const protein = parseDecimal(d.protein);
  const carbs = parseDecimal(d.carbs);
  const fat = parseDecimal(d.fat);
  const fiber = d.fiber.trim() === '' ? null : parseDecimal(d.fiber);
  if (kcal == null || kcal < 500 || kcal > 10000) return 'Cel kalorii powinien mieścić się między 500 a 10 000 kcal';
  if (protein == null || carbs == null || fat == null) return 'Uzupełnij cele białka, węglowodanów i tłuszczów';
  if ([protein, carbs, fat].some((v) => v > 1000)) return 'Cele makroskładników wyglądają na zbyt duże';
  if (d.fiber.trim() !== '' && (fiber == null || fiber > 200)) return 'Nieprawidłowy cel błonnika';
  return { kcal: Math.round(kcal), protein, carbs, fat, fiber };
}

export function GoalsForm({ draft, onChange }: { draft: GoalsDraft; onChange: (d: GoalsDraft) => void }) {
  const t = useTheme();
  const set = (k: keyof GoalsDraft) => (v: string) => onChange({ ...draft, [k]: v });
  const p = parseDecimal(draft.protein) ?? 0;
  const c = parseDecimal(draft.carbs) ?? 0;
  const f = parseDecimal(draft.fat) ?? 0;
  const fromMacros = 4 * p + 4 * c + 9 * f;
  const kcal = parseDecimal(draft.kcal);
  return (
    <View style={{ gap: space(3) }}>
      <Field testID="goal-kcal" label="Kalorie" suffix="kcal" keyboardType="number-pad" value={draft.kcal} onChangeText={set('kcal')} placeholder="np. 2500" returnKeyType="done" />
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <Field containerStyle={{ flex: 1 }} testID="goal-protein" label="Białko" suffix="g" keyboardType="decimal-pad" value={draft.protein} onChangeText={set('protein')} placeholder="0" />
        <Field containerStyle={{ flex: 1 }} testID="goal-carbs" label="Węglowodany" suffix="g" keyboardType="decimal-pad" value={draft.carbs} onChangeText={set('carbs')} placeholder="0" />
      </View>
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <Field containerStyle={{ flex: 1 }} testID="goal-fat" label="Tłuszcze" suffix="g" keyboardType="decimal-pad" value={draft.fat} onChangeText={set('fat')} placeholder="0" />
        <Field containerStyle={{ flex: 1 }} testID="goal-fiber" label="Błonnik (opcjonalnie)" suffix="g" keyboardType="decimal-pad" value={draft.fiber} onChangeText={set('fiber')} placeholder="—" />
      </View>
      {fromMacros > 0 ? (
        <T v="caption" color={t.textMuted}>
          Makroskładniki dają ok. {formatNumber(fromMacros, 0)} kcal
          {kcal ? ` (${fromMacros > kcal ? '+' : ''}${formatNumber(fromMacros - kcal, 0)} względem celu)` : ''} — tylko informacyjnie.
        </T>
      ) : null}
    </View>
  );
}
