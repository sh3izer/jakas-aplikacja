import { dailyGlLevel, dailyGlycemicLoad, glycemicLoad, isValidGi, portionGlLevel } from '../core/glycemic';

describe('glycemic load', () => {
  it('ŁG = IG × węglowodany / 100', () => {
    // 150 g ugotowanego ryżu (~28 g węglowodanów / 100 g) przy IG 58 → 42 g × 58 / 100
    expect(glycemicLoad(58, 42)).toBeCloseTo(24.36);
    expect(glycemicLoad(0, 50)).toBe(0);
  });

  it('never guesses: unknown GI or carbs → null', () => {
    expect(glycemicLoad(null, 40)).toBeNull();
    expect(glycemicLoad(undefined, 40)).toBeNull();
    expect(glycemicLoad(55, null)).toBeNull();
    expect(glycemicLoad(140, 40)).toBeNull();
    expect(isValidGi(-1)).toBe(false);
    expect(isValidGi(100)).toBe(true);
  });

  it('portion thresholds: ≤10 low, 11–19 medium, ≥20 high', () => {
    expect(portionGlLevel(10)).toBe('low');
    expect(portionGlLevel(10.4)).toBe('low');
    expect(portionGlLevel(11)).toBe('medium');
    expect(portionGlLevel(19.4)).toBe('medium');
    expect(portionGlLevel(20)).toBe('high');
  });

  it('daily thresholds: <80 low, 80–120 medium, >120 high', () => {
    expect(dailyGlLevel(79)).toBe('low');
    expect(dailyGlLevel(80)).toBe('medium');
    expect(dailyGlLevel(120)).toBe('medium');
    expect(dailyGlLevel(121)).toBe('high');
  });

  it('day total counts items with carbs but no GI separately', () => {
    const r = dailyGlycemicLoad([
      { gi: 50, carbs: 40 },
      { gi: null, carbs: 0 }, // e.g. meat — no carbs, no GI needed
      { gi: null, carbs: null },
      { gi: undefined, carbs: 30 },
    ]);
    expect(r).toEqual({ total: 20, withoutGi: 1 });
  });
});
