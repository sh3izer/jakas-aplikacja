import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getRepo } from '../services/database';

export type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';
export type SectionId = 'summary' | 'macros' | 'extras' | 'entries';

export interface Goals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Optional goal — null hides the fiber bar target. */
  fiber: number | null;
}

export interface Settings {
  onboarded: boolean;
  goals: Goals;
  theme: 'system' | 'light' | 'dark';
  macroColors: Record<MacroKey, string>;
  sections: { id: SectionId; visible: boolean }[];
  haptics: boolean;
  /** Access code for AI label scanning (must match KES_ACCESS_CODE on the server). */
  aiScanCode: string;
  /** Show glycemic load (for insulin resistance). Off by default. */
  glycemicLoad: boolean;
  /** Scanned table with both columns: save the „porcja” column (whole dish) — remembered from the last choice. */
  scanWholeDish: boolean;
}

export const MACRO_PALETTE = ['#4F7CFF', '#8B6CFF', '#1FB5A9', '#3FB66B', '#F2B53A', '#FF8A3D', '#F0566E', '#E36FD1', '#7A8494'];

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  goals: { kcal: 2000, protein: 120, carbs: 220, fat: 70, fiber: 30 },
  theme: 'system',
  macroColors: { protein: '#4F7CFF', carbs: '#F2B53A', fat: '#F0566E', fiber: '#3FB66B' },
  sections: [
    { id: 'summary', visible: true },
    { id: 'macros', visible: true },
    { id: 'extras', visible: true },
    { id: 'entries', visible: true },
  ],
  haptics: true,
  aiScanCode: '',
  glycemicLoad: false,
  scanWholeDish: false,
};

export const SECTION_LABELS: Record<SectionId, string> = {
  summary: 'Podsumowanie kalorii',
  macros: 'Paski makroskładników',
  extras: 'Cukry i sól',
  entries: 'Lista produktów',
};

/** Merges stored settings with defaults so new fields appear after updates. */
export function mergeSettings(stored: Partial<Settings> | null): Settings {
  if (!stored) return DEFAULT_SETTINGS;
  const known = new Set(DEFAULT_SETTINGS.sections.map((s) => s.id));
  const sections = (stored.sections ?? []).filter((s) => known.has(s.id));
  for (const s of DEFAULT_SETTINGS.sections) if (!sections.some((x) => x.id === s.id)) sections.push(s);
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    goals: { ...DEFAULT_SETTINGS.goals, ...stored.goals },
    macroColors: { ...DEFAULT_SETTINGS.macroColors, ...stored.macroColors },
    sections,
  };
}

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<void>;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const current = useRef<Settings>(DEFAULT_SETTINGS);

  useEffect(() => {
    let alive = true;
    getRepo()
      .then((r) => r.getSetting<Partial<Settings>>('app.settings'))
      .then((s) => {
        if (!alive) return;
        current.current = mergeSettings(s);
        setSettings(current.current);
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const update = useCallback(async (patch: Partial<Settings>) => {
    const next: Settings = { ...current.current, ...patch };
    current.current = next;
    setSettings(next);
    const repo = await getRepo();
    await repo.setSetting('app.settings', next);
  }, []);

  const value = useMemo(() => ({ settings, loaded, update }), [settings, loaded, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}
