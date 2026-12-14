import { AiLabel, AI_LABEL_SCHEMA, tableFromAi, validateAiLabel } from '../core/ocr/labelAi';
import { finalizeTable, impliedPortionSize, parseNutritionTable } from '../core/ocr/parseNutritionTable';

const base = (values: Partial<AiLabel['values']>, extra: Partial<AiLabel> = {}): AiLabel => ({
  is_nutrition_label: true,
  basis: '100g',
  portion_size: null,
  package_size: null,
  product_name: null,
  barcode: null,
  values: { kcal: null, kj: null, fat: null, carbs: null, sugars: null, fiber: null, protein: null, salt: null, sodium_mg: null, ...values },
  uncertain: [],
  portion_values: null,
  portion_uncertain: [],
  note: '',
  ...extra,
});

const granola = { kcal: 368, kj: 1554, fat: 6.5, carbs: 60, sugars: 1.2, fiber: 9.8, protein: 13, salt: 0.02 };

describe('tableFromAi', () => {
  it('keeps clean, consistent values as ok', () => {
    const t = tableFromAi(base(granola, { portion_size: 30, package_size: 500 }));
    expect(t.basis).toMatchObject({ unit: 'g', amount: 100, detected: true });
    expect(t.fields.kcal).toMatchObject({ value: 368, status: 'ok' });
    expect(t.fields.salt).toMatchObject({ value: 0.02, status: 'ok' });
    expect(t.servingSize).toBe(30);
    expect(t.packageSize).toBe(500);
  });

  it('flags fields the model was unsure about', () => {
    const t = tableFromAi(base(granola, { uncertain: ['fiber'] }));
    expect(t.fields.fiber.status).toBe('review');
    expect(t.fields.protein.status).toBe('ok');
  });

  it('flags kcal that disagrees with the printed kJ', () => {
    const t = tableFromAi(base({ ...granola, kcal: 868 }));
    expect(t.fields.kcal.status).toBe('review');
    expect(t.fields.kcal.reason).toMatch(/kJ/);
  });

  it('converts kJ-only and sodium-only labels, always for review', () => {
    const t = tableFromAi(base({ ...granola, kcal: null, salt: null, sodium_mg: 400 }));
    expect(t.fields.kcal).toMatchObject({ value: 371, status: 'review' });
    expect(t.fields.salt).toMatchObject({ value: 1, status: 'review' });
  });

  it('drops physically impossible values instead of showing them', () => {
    const t = tableFromAi(base({ ...granola, kcal: 9900, salt: 3000 }));
    expect(t.fields.kcal).toMatchObject({ value: null, status: 'review' });
    expect(t.fields.kcal.reason).toMatch(/niemożliwe/);
    expect(t.fields.salt).toMatchObject({ value: null, status: 'review' });
  });

  it('uses portion limits scaled by the portion size', () => {
    const t = tableFromAi(base({ kcal: 450, fat: 20, carbs: 50, protein: 15 }, { basis: 'portion', portion_size: 150 }));
    expect(t.basis.unit).toBe('portion');
    expect(t.fields.kcal.value).toBe(450);
  });
});

describe('validateAiLabel', () => {
  it('rejects malformed answers and drops non-numeric values', () => {
    expect(() => validateAiLabel(null)).toThrow();
    expect(() => validateAiLabel({ is_nutrition_label: true, basis: 'per jar' })).toThrow();
    const v = validateAiLabel({ ...base(granola), values: { ...granola, fat: '6,5' }, uncertain: ['fat', 'bogus'] });
    expect(v.values.fat).toBeNull();
    expect(v.uncertain).toEqual(['fat']);
  });

  it('schema lists every property as required (structured outputs)', () => {
    expect([...AI_LABEL_SCHEMA.required].sort()).toEqual(Object.keys(AI_LABEL_SCHEMA.properties).sort());
    expect([...AI_LABEL_SCHEMA.properties.values.required].sort()).toEqual(Object.keys(AI_LABEL_SCHEMA.properties.values.properties).sort());
  });
});

describe('AI label: barcode', () => {
  it('keeps a printed EAN-13 with a valid check digit', () => {
    const v = validateAiLabel({ ...base(granola), barcode: '5 900259 000804' });
    expect(v.barcode).toBe('5900259000804');
    expect(tableFromAi(v).barcode).toBe('5900259000804');
  });

  it('drops a code with a wrong check digit or missing digits', () => {
    expect(validateAiLabel({ ...base(granola), barcode: '5900259000805' }).barcode).toBeNull();
    expect(validateAiLabel({ ...base(granola), barcode: '590025900' }).barcode).toBeNull();
    expect(validateAiLabel({ ...base(granola), barcode: 42 }).barcode).toBeNull();
  });
});

describe('local OCR: impossible values', () => {
  it('a lost decimal comma that yields 989 g of protein is discarded', () => {
    const lines = ['Wartość odżywcza w 100 g', 'Wartość energetyczna 1554 kJ / 368 kcal', 'Tłuszcz 6,5 g', 'Węglowodany 60 g', 'Białko 989 g', 'Sól 0,02 g'].map((text, i) => ({ text, confidence: 0.95, x: 0, y: i * 20, width: 300, height: 16 }));
    const t = parseNutritionTable(lines);
    expect(t.fields.protein).toMatchObject({ value: null, status: 'review' });
    expect(t.fields.fat.value).toBe(6.5);
  });

  it('finalizeTable leaves plausible values untouched', () => {
    const t = finalizeTable(tableFromAi(base(granola)));
    expect(t.fields.carbs).toMatchObject({ value: 60, status: 'ok' });
  });
});

describe('AI label: portion column (ready meals without a printed weight)', () => {
  const empty = { kcal: null, kj: null, fat: null, carbs: null, sugars: null, fiber: null, protein: null, salt: null, sodium_mg: null };
  const meal = base(
    { kcal: 142, kj: 595, fat: 5.1, carbs: 14, sugars: 2.3, fiber: 1.8, protein: 9.6, salt: 0.6 },
    { portion_values: { ...empty, kcal: 497, kj: 2083, fat: 17.9, carbs: 49, sugars: 8.1, fiber: 6.3, protein: 33.6, salt: 2.1 }, portion_uncertain: ['fat'] },
  );
  it('keeps the portion column as a second table on the basis of 1 portion', () => {
    const t = tableFromAi(meal);
    expect(t.basis.unit).toBe('g');
    expect(t.fields.kcal.value).toBe(142);
    expect(t.portionTable?.basis).toMatchObject({ unit: 'portion', amount: 1 });
    expect(t.portionTable?.fields.kcal).toMatchObject({ value: 497, status: 'ok' });
    expect(t.portionTable?.fields.protein).toMatchObject({ value: 33.6, status: 'ok' });
    expect(t.portionTable?.fields.fat.status).toBe('review');
  });
  it('estimates the weight from the two kcal values (display only)', () => {
    expect(impliedPortionSize(tableFromAi(meal))).toBe(350);
  });
  it('a disagreeing kJ in the portion column is flagged', () => {
    const t = tableFromAi({ ...meal, portion_values: { ...meal.portion_values!, kcal: 597 } });
    expect(t.portionTable?.fields.kcal.status).toBe('review');
  });
  it('validate: drops an all-null portion column and ignores it for portion-only labels', () => {
    const a = validateAiLabel({ ...meal, portion_values: empty });
    expect(a.portion_values).toBeNull();
    const b = validateAiLabel({ ...meal, basis: 'portion' });
    expect(b.portion_values).toBeNull();
    expect(tableFromAi(b).portionTable ?? null).toBeNull();
    const c = validateAiLabel({ ...meal, portion_values: undefined });
    expect(c.portion_values).toBeNull();
  });
});
