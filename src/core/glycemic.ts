/**
 * Glycemic load (ładunek glikemiczny) — optional, off by default.
 *
 *   ŁG = IG × węglowodany przyswajalne w porcji [g] / 100
 *
 * On EU labels „Węglowodany” already excludes fibre, so the label value is
 * used as available carbohydrate. The glycemic index (IG) is never guessed:
 * the user enters it for a product (from published GI tables); without it no
 * load is shown.
 *
 * Commonly used thresholds — per portion: ≤ 10 low, 11–19 medium, ≥ 20 high;
 * per day: < 80 low, 80–120 medium, > 120 high.
 */
export type GlLevel = 'low' | 'medium' | 'high';

export const GL_LEVEL_LABEL: Record<GlLevel, string> = { low: 'niski', medium: 'średni', high: 'wysoki' };

export function isValidGi(gi: unknown): gi is number {
  return typeof gi === 'number' && Number.isFinite(gi) && gi >= 0 && gi <= 100;
}

/** ŁG of a portion, or null when GI or carbs are unknown. */
export function glycemicLoad(gi: number | null | undefined, carbsGrams: number | null | undefined): number | null {
  if (!isValidGi(gi) || carbsGrams == null || !Number.isFinite(carbsGrams) || carbsGrams < 0) return null;
  return (gi * carbsGrams) / 100;
}

/** Level of a single portion (rounded first, so 10.4 counts as 10 = low). */
export function portionGlLevel(gl: number): GlLevel {
  const r = Math.round(gl);
  return r <= 10 ? 'low' : r < 20 ? 'medium' : 'high';
}

export function dailyGlLevel(total: number): GlLevel {
  const r = Math.round(total);
  return r < 80 ? 'low' : r <= 120 ? 'medium' : 'high';
}

/**
 * Day total from eaten items. Items with no carbohydrates add 0 even without
 * GI; items with carbs but no GI are counted in `withoutGi` so the total is
 * never shown as complete when it is not.
 */
export function dailyGlycemicLoad(items: { gi?: number | null; carbs: number | null }[]): { total: number; withoutGi: number } {
  let total = 0;
  let withoutGi = 0;
  for (const it of items) {
    if (it.carbs == null || it.carbs <= 0) continue;
    const gl = glycemicLoad(it.gi, it.carbs);
    if (gl == null) withoutGi++;
    else total += gl;
  }
  return { total, withoutGi };
}
