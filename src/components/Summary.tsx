import React, { useEffect } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { formatNumber, roundTo } from '../core/nutrition';
import type { NutrientKey } from '../core/nutrition';
import { radius, space, useTheme } from '../theme';
import type { Goals, MacroKey } from '../state/settings';
import { Card, T } from './ui';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const EASE = Easing.bezier(0.25, 0.9, 0.2, 1);

/** Central calorie card: ring + eaten / goal / remaining. */
export function CalorieSummary({ eaten, goal }: { eaten: number; goal: number }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const size = Math.round(Math.max(118, Math.min(160, width * 0.38)));
  const stroke = 14;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = goal > 0 ? eaten / goal : 0;
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(Math.min(pct, 1), { duration: 700, easing: EASE });
  }, [pct, p]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - p.value) }));
  const over = eaten > goal;
  const remaining = roundTo(goal - eaten, 0);

  return (
    <Card style={styles.card}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.track} strokeWidth={stroke} fill="none" />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={over ? t.danger : t.accent}
            strokeWidth={stroke}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${c} ${c}`}
            animatedProps={props}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <T v="title" style={{ fontSize: size > 140 ? 34 : 28, fontVariant: ['tabular-nums'] }}>{formatNumber(Math.abs(remaining), 0)}</T>
          <T v="caption">{over ? 'kcal ponad cel' : 'kcal zostało'}</T>
        </View>
      </View>
      <View style={styles.stats}>
        <Stat label="Spożyto" value={eaten} />
        <Stat label="Cel" value={goal} />
        <Stat label={over ? 'Nadwyżka' : 'Pozostało'} value={Math.abs(goal - eaten)} color={over ? t.danger : undefined} />
        <View style={[styles.pct, { backgroundColor: t.surfaceAlt }]}>
          <T v="caption" color={over ? t.danger : t.text}>{formatNumber(pct * 100, 0)}% celu</T>
        </View>
      </View>
    </Card>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <View style={{ marginBottom: space(2) }}>
      <T v="caption">{label}</T>
      <T v="number" color={color} style={{ fontSize: 19 }}>
        {formatNumber(value, 0)} <T v="caption">kcal</T>
      </T>
    </View>
  );
}

export const MACRO_LABELS: Record<MacroKey, string> = { protein: 'Białko', carbs: 'Węglowodany', fat: 'Tłuszcze', fiber: 'Błonnik' };

/** Animated macro bars with amount, goal, remaining and percent. */
export function MacroBars({ values, missing, total, goals, colors, order = ['protein', 'carbs', 'fat', 'fiber'] }: {
  values: Record<MacroKey, number>;
  missing?: Partial<Record<NutrientKey, number>>;
  total?: number;
  goals: Goals;
  colors: Record<MacroKey, string>;
  order?: MacroKey[];
}) {
  return (
    <Card style={{ paddingVertical: space(4) }}>
      {order.map((k, i) => (
        <MacroBar key={k} label={MACRO_LABELS[k]} value={values[k]} missing={missing?.[k] ?? 0} total={total} goal={k === 'fiber' ? goals.fiber : goals[k]} color={colors[k]} last={i === order.length - 1} />
      ))}
    </Card>
  );
}

export function MacroBar({ label, value: raw, goal, color, last, unit = 'g', missing = 0, total }: { label: string; value: number; goal: number | null; color: string; last?: boolean; unit?: string; missing?: number; total?: number }) {
  // Remaining/percent computed from the displayed (rounded) value so numbers add up.
  const value = roundTo(raw, 1);
  const allMissing = total != null && total > 0 && missing >= total;
  const t = useTheme();
  const pct = goal && goal > 0 ? value / goal : 0;
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(Math.min(pct, 1), { duration: 650, easing: EASE });
  }, [pct, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  const over = goal != null && value > goal;
  const remaining = goal != null ? goal - value : null;
  return (
    <View style={{ marginBottom: last ? 0 : space(4) }} accessible accessibilityLabel={`${label}: ${formatNumber(value)} z ${goal ?? 'brak celu'} ${unit}`}>
      <View style={styles.barHead}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[styles.swatch, { backgroundColor: color }]} />
          <T v="label">{label}</T>
        </View>
        <T v="number" style={{ fontSize: 14 }}>
          {allMissing ? '—' : formatNumber(value)}
          <T v="caption">{goal != null ? ` / ${formatNumber(goal, 0)} ${unit}` : ` ${unit}`}</T>
        </T>
      </View>
      <View style={[styles.track, { backgroundColor: t.track }]}>
        <Animated.View style={[styles.fill, { backgroundColor: over ? t.danger : color }, fill]} />
      </View>
      {missing > 0 ? (
        <T v="caption" color={t.warning} style={{ marginTop: 5 }}>
          {allMissing ? 'brak danych w produktach' : `bez danych: ${missing} ${missing === 1 ? 'produkt' : 'prod.'}`}
        </T>
      ) : null}
      {goal != null ? (
        <View style={styles.barFoot}>
          <T v="caption" color={over ? t.danger : t.textMuted}>
            {over ? `+${formatNumber(-remaining!)} ${unit} ponad cel` : `zostało ${formatNumber(remaining!)} ${unit}`}
          </T>
          <T v="caption" color={over ? t.danger : t.textMuted}>{formatNumber(pct * 100, 0)}%</T>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space(5) },
  center: { alignItems: 'center', justifyContent: 'center' },
  stats: { flex: 1 },
  pct: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7 },
  swatch: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  track: { height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
  barFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
});
