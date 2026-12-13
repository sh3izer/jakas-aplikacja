/** Browser pickers for time / date (iPhone: scroll wheels). See WhenInput.tsx. */
import React, { useState } from 'react';
import { View } from 'react-native';
import { T } from './ui';
import { parseTime } from '../core/reminders';
import { radius, useTheme } from '../theme';

function NativeInput({ type, value, onChange, min, label, testID }: { type: 'time' | 'date'; value: string; onChange: (v: string) => void; min?: string; label?: string; testID?: string }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View>
      {label ? <T v="caption" style={{ marginBottom: 6 }}>{label}</T> : null}
      <input
        data-testid={testID}
        aria-label={label}
        type={type}
        value={value}
        min={min}
        onChange={(e) => {
          const v = e.target.value;
          if (type === 'time') {
            const p = parseTime(v);
            if (p) onChange(p);
          } else if (/^\d{4}-\d{2}-\d{2}$/.test(v) && (!min || v >= min)) onChange(v);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          boxSizing: 'border-box',
          width: '100%',
          minHeight: 48,
          padding: '10px 14px',
          fontSize: 17,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          color: t.text,
          background: t.surfaceAlt,
          border: `1.5px solid ${focused ? t.textMuted : 'transparent'}`,
          borderRadius: radius.md,
          outline: 'none',
          colorScheme: t.dark ? 'dark' : 'light',
          WebkitAppearance: 'none',
          textAlign: 'left',
        }}
      />
    </View>
  );
}

export function TimeInput(p: { value: string; onChange: (v: string) => void; label?: string; testID?: string }) {
  return <NativeInput type="time" {...p} />;
}

export function DateInput(p: { value: string; onChange: (v: string) => void; min?: string; label?: string; testID?: string }) {
  return <NativeInput type="date" {...p} />;
}
