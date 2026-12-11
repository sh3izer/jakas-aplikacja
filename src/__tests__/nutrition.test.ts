import {
  Reference, emptyNutrients, estimateKcal, formatNumber, formatNutrient, parseDecimal, roundNutrient, roundTo,
  scaleNutrients, servingsToQuantity, sumNutrients, validateReference,
} from '../core/nutrition';

const ref = (n: Partial<ReturnType<typeof emptyNutrients>>, unit: Reference['unit'] = 'g', amount = 100): Reference => ({
  unit, amount, nutrients: { ...emptyNutrients(), ...n },
});

describe('scaleNutrients', () => {
  it('scales the specification example (100 g -> 150 g)', () => {
    const r = scaleNutrients(ref({ kcal: 200, protein: 20, carbs: 10, fat: 8 }), 150);
    expect(r.kcal).toBe(300);
    expect(r.protein).toBe(30);
    expect(r.carbs).toBe(15);
    expect(r.fat).toBe(12);
  });

  it('keeps unknown values unknown instead of 0', () => {
    const r = scaleNutrients(ref({ kcal: 100 }), 50);
    expect(r.kcal).toBe(50);
    expect(r.fiber).toBeNull();
  });

  it('handles ml and portion bases', () => {
    expect(scaleNutrients(ref({ kcal: 42 }, 'ml'), 330).kcal).toBeCloseTo(138.6, 6);
    expect(scaleNutrients(ref({ kcal: 650, protein: 30 }, 'portion', 1), 2).kcal).toBe(1300);
    expect(scaleNutrients(ref({ kcal: 650 }, 'portion', 1), 0.5).kcal).toBe(325);
  });

  it('zero quantity gives zero', () => {
    expect(scaleNutrients(ref({ kcal: 300 }), 0).kcal).toBe(0);
  });

  it('rejects invalid quantities and references', () => {
    expect(() => scaleNutrients(ref({ kcal: 1 }), -1)).toThrow();
    expect(() => scaleNutrients(ref({ kcal: 1 }), NaN)).toThrow();
    expect(() => scaleNutrients(ref({ kcal: 1 }, 'g', 0), 10)).toThrow();
  });

  it('is idempotent with respect to the reference (no double conversion)', () => {
    const r = ref({ kcal: 200, protein: 20 });
    const a = scaleNutrients(r, 150);
    const b = scaleNutrients(r, 150);
    expect(a).toEqual(b);
    expect(r.nutrients.kcal).toBe(200); // reference not mutated
  });
});

describe('sumNutrients', () => {
  it('sums unrounded and counts unknowns', () => {
    const t = sumNutrients([
      { ...emptyNutrients(), kcal: 100.4, protein: 1.25 },
      { ...emptyNutrients(), kcal: 100.4, protein: 1.25 },
      { ...emptyNutrients(), kcal: 100.4 },
    ]);
    expect(t.values.kcal).toBeCloseTo(301.2, 6);
    expect(roundNutrient('kcal', t.values.kcal)).toBe(301);
    expect(t.values.protein).toBe(2.5);
    expect(t.missing.protein).toBe(1);
  });
});

describe('rounding & formatting', () => {
  it('rounds half up despite float issues', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2.45, 1)).toBe(2.5);
    expect(roundNutrient('salt', 0.125)).toBe(0.13);
    expect(roundNutrient('protein', 12.349)).toBe(12.3);
  });
  it('formats with a Polish decimal comma', () => {
    expect(formatNumber(12.5)).toBe('12,5');
    expect(formatNumber(12)).toBe('12');
    expect(formatNutrient('kcal', 299.6)).toBe('300 kcal');
    expect(formatNutrient('salt', 1.256)).toBe('1,26 g');
    expect(formatNutrient('fat', null)).toBe('—');
  });
});

describe('parseDecimal', () => {
  it.each([
    ['12,5', 12.5], ['12.5', 12.5], ['1 046', 1046], ['1.046,5', 1046.5], ['1,046.5', 1046.5],
    ['0', 0], [',5', 0.5], [' 7 ', 7], ['150', 150],
  ])('%s -> %s', (input, out) => expect(parseDecimal(input)).toBe(out));
  it.each(['', 'abc', '-5', '1,2,3', '12g', '1.2.3'])('rejects %p', (input) => expect(parseDecimal(input)).toBeNull());
});

describe('validateReference', () => {
  it('accepts a consistent product', () => {
    expect(validateReference(ref({ kcal: 365, protein: 7, carbs: 80, sugars: 0.2, fat: 0.6, fiber: 1.3, salt: 0.01 }))).toEqual([]);
  });
  it('flags sugars > carbs, kcal/macro mismatch and >100 g mass', () => {
    const issues = validateReference(ref({ kcal: 50, protein: 30, carbs: 50, sugars: 60, fat: 30 }));
    const fields = issues.map((i) => i.field);
    expect(fields).toContain('sugars');
    expect(fields).toContain('kcal');
    expect(fields).toContain('general');
  });
  it('flags kJ typed as kcal', () => {
    expect(validateReference(ref({ kcal: 1046 })).some((i) => i.field === 'kcal')).toBe(true);
  });
  it('estimates kcal with Atwater factors', () => {
    expect(estimateKcal({ protein: 20, carbs: 10, fat: 8, fiber: null })).toBe(192);
  });
});

describe('servings', () => {
  it('converts servings to the basis unit', () => {
    expect(servingsToQuantity({ label: 'kromka', size: 35 }, 3)).toBe(105);
    expect(() => servingsToQuantity({ label: 'x', size: 0 }, 1)).toThrow();
  });
});
