/**
 * Time and date inputs. Native: a text field ("20:00", "2026-12-24");
 * the web build (WhenInput.web.tsx) uses the browser's own pickers, which on
 * iPhone are the familiar scroll wheels.
 */
import React, { useState } from 'react';
import { Field } from './ui';
import { parseTime } from '../core/reminders';

export function TimeInput({ value, onChange, label, testID }: { value: string; onChange: (v: string) => void; label?: string; testID?: string }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  return (
    <Field
      testID={testID}
      label={label}
      value={text}
      onChangeText={(v) => {
        setText(v);
        const t = parseTime(v);
        if (t) onChange(t);
      }}
      onBlur={() => setText(value)}
      placeholder="20:00"
      keyboardType="numbers-and-punctuation"
      warning={text && !parseTime(text) ? 'Wpisz godzinę, np. 20:00' : null}
    />
  );
}

export function DateInput({ value, onChange, min, label, testID }: { value: string; onChange: (v: string) => void; min?: string; label?: string; testID?: string }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  const ok = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && (!min || v >= min);
  return (
    <Field
      testID={testID}
      label={label}
      value={text}
      onChangeText={(v) => {
        setText(v);
        if (ok(v)) onChange(v);
      }}
      placeholder="RRRR-MM-DD"
      warning={text && !ok(text) ? 'Data w formacie RRRR-MM-DD' : null}
    />
  );
}
