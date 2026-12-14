import { OcrLine, extractNumbers, impliedPortionSize, needsReview, normalizeText, parseNutritionTable } from '../core/ocr/parseNutritionTable';

const lines = (...t: string[]): OcrLine[] => t.map((text) => ({ text, confidence: 1 }));

describe('normalizeText', () => {
  it('strips diacritics and fixes OCR digit confusions', () => {
    expect(normalizeText('Tłuszcz 1O,5 g')).toBe('tluszcz 10,5 g');
    expect(normalizeText('Białko O,4 g')).toBe('bialko 0,4 g');
    expect(normalizeText('Sól 1, 2 g')).toBe('sol 1,2 g');
  });
  it('extracts numbers with units and "<"', () => {
    const t = extractNumbers(normalizeText('Błonnik <0,5 g 12%'));
    expect(t[0]).toMatchObject({ value: 0.5, unit: 'g', lessThan: true });
    expect(t[1]).toMatchObject({ value: 12, unit: '%' });
  });
});

describe('parseNutritionTable — typical Polish table (per 100 g + portion)', () => {
  const t = parseNutritionTable(lines(
    'Wartość odżywcza', 'w 100 g', 'w porcji 30 g', '%RWS*',
    'Wartość energetyczna 1554 kJ / 368 kcal 466 kJ / 110 kcal 6%',
    'Tłuszcz 6,5 g 2,0 g 3%',
    'w tym kwasy tłuszczowe nasycone 1,1 g 0,3 g 2%',
    'Węglowodany 60 g 18 g 7%',
    'w tym cukry 1,2 g 0,4 g <1%',
    'Błonnik 9,8 g 2,9 g',
    'Białko 13 g 3,9 g 8%',
    'Sól 0,02 g <0,01 g 0%',
  ));
  it('detects basis and serving', () => {
    expect(t.basis).toMatchObject({ unit: 'g', amount: 100, detected: true });
    expect(t.servingSize).toBe(30);
  });
  it('reads the 100 g column', () => {
    expect(t.fields.kcal).toMatchObject({ value: 368, status: 'ok' });
    expect(t.fields.fat).toMatchObject({ value: 6.5, status: 'ok' });
    expect(t.fields.carbs).toMatchObject({ value: 60, status: 'ok' });
    expect(t.fields.sugars).toMatchObject({ value: 1.2, status: 'ok' });
    expect(t.fields.fiber).toMatchObject({ value: 9.8, status: 'ok' });
    expect(t.fields.protein).toMatchObject({ value: 13, status: 'ok' });
    expect(t.fields.salt).toMatchObject({ value: 0.02, status: 'ok' });
    expect(needsReview(t)).toBe(false);
  });
});

describe('parseNutritionTable — beverage per 100 ml, energy split over two rows', () => {
  const t = parseNutritionTable(lines(
    'Informacja żywieniowa / 100 ml',
    'Energia 180 kJ',
    '42 kcal',
    'Tłuszcz 0 g',
    'Węglowodany 10,6 g',
    'w tym cukry 10,6 g',
    'Białko 0 g',
    'Sól 0 g',
  ));
  it('detects ml and reads kcal from the next line', () => {
    expect(t.basis.unit).toBe('ml');
    expect(t.fields.kcal.value).toBe(42);
    expect(t.fields.carbs.value).toBe(10.6);
    expect(t.fields.sugars.value).toBe(10.6);
    expect(t.fields.fiber.status).toBe('missing');
  });
});

describe('parseNutritionTable — uncertain reads are flagged, not trusted', () => {
  it('flags low confidence lines', () => {
    const t = parseNutritionTable([
      { text: 'Wartości odżywcze w 100 g', confidence: 1 },
      { text: 'Energia 250 kcal', confidence: 1 },
      { text: 'Białko 12 g', confidence: 0.3 },
      { text: 'Tłuszcz 10 g', confidence: 1 },
      { text: 'Węglowodany 28 g', confidence: 1 },
    ]);
    expect(t.fields.protein.status).toBe('review');
    expect(t.fields.protein.reason).toMatch(/pewność/);
    expect(needsReview(t)).toBe(true);
  });
  it('converts kJ-only energy and flags it', () => {
    const t = parseNutritionTable(lines('100 g', 'Energy 1046 kJ', 'Fat 3 g', 'Carbohydrate 45 g', 'Protein 10 g'));
    expect(t.fields.kcal.value).toBe(250);
    expect(t.fields.kcal.status).toBe('review');
  });
  it('flags "<" values', () => {
    const t = parseNutritionTable(lines('w 100 g', 'Energia 400 kcal', 'Tłuszcz 1 g', 'Węglowodany 90 g', 'Białko 8 g', 'Błonnik <0,5 g'));
    expect(t.fields.fiber).toMatchObject({ value: 0.5, status: 'review' });
  });
  it('flags implausible combinations (kcal vs macros)', () => {
    const t = parseNutritionTable(lines('w 100 g', 'Energia 90 kcal', 'Tłuszcz 20 g', 'Węglowodany 50 g', 'Białko 10 g'));
    expect(t.fields.kcal.status).toBe('review');
    expect(t.fields.fat.status).toBe('review');
  });
  it('flags missing basis', () => {
    const t = parseNutritionTable(lines('Energia 250 kcal', 'Białko 10 g'));
    expect(t.basis.detected).toBe(false);
    expect(needsReview(t)).toBe(true);
  });
  it('derives salt from sodium in mg and flags it', () => {
    const t = parseNutritionTable(lines('per 100 g', 'Energy 200 kcal', 'Sodium 400 mg'));
    expect(t.fields.salt).toMatchObject({ value: 1, status: 'review' });
  });
});

describe('parseNutritionTable — bounding boxes (label and value split)', () => {
  it('merges fragments on the same visual row and respects column order', () => {
    const box = (text: string, x: number, y: number): OcrLine => ({ text, x, y, width: 0.2, height: 0.04, confidence: 1 });
    const t = parseNutritionTable([
      box('Wartość odżywcza', 0.05, 0.1), box('Porcja 25 g', 0.45, 0.1), box('100 g', 0.7, 0.1),
      box('Energia', 0.05, 0.2), box('130 kcal', 0.45, 0.205), box('520 kcal', 0.7, 0.198),
      box('Tłuszcz', 0.05, 0.3), box('7,5 g', 0.45, 0.3), box('30 g', 0.7, 0.3),
      box('Węglowodany', 0.05, 0.4), box('14 g', 0.45, 0.4), box('56 g', 0.7, 0.4),
      box('Białko', 0.05, 0.5), box('1,5 g', 0.45, 0.5), box('6 g', 0.7, 0.5),
    ]);
    expect(t.basis).toMatchObject({ unit: 'g', amount: 100 });
    expect(t.servingSize).toBe(25);
    expect(t.fields.kcal.value).toBe(520);
    expect(t.fields.fat.value).toBe(30);
    expect(t.fields.carbs.value).toBe(56);
    expect(t.fields.protein.value).toBe(6);
  });
});

describe('parseNutritionTable — typical OCR mistakes seen with real engines', () => {
  it('flags a lost decimal comma using the portion column', () => {
    const t = parseNutritionTable(lines('Wartość odżywcza w 100 g w porcji 30 g', 'Energia 368 kcal 110 kcal', 'Tłuszcz 6,5 g 2,0 g', 'Węglowodany 60 g 18 g', 'w tym cukry 12g 0,4 g', 'Białko 13 g 3,9 g'));
    expect(t.fields.sugars).toMatchObject({ value: 12, status: 'review' });
    expect(t.fields.sugars.reason).toMatch(/kolumną porcji/);
    expect(t.fields.fat.status).toBe('ok');
    expect(t.fields.kcal.status).toBe('ok');
  });
  it('repairs "g" misread as "9" but still asks for review', () => {
    const t = parseNutritionTable(lines('w 100 g', 'Energia 250 kcal', 'Tłuszcz 12 g', 'Węglowodany 3,59', 'Białko 32 g'));
    expect(t.fields.carbs).toMatchObject({ value: 3.5, status: 'review' });
  });
  it('accepts "ł" read as "t" in labels', () => {
    const t = parseNutritionTable(lines('w 100 g', 'Energia 250 kcal', 'Btonnik 3 g', 'Biatko 10 g'));
    expect(t.fields.fiber.value).toBe(3);
    expect(t.fields.protein.value).toBe(10);
  });
  it('honours a custom confidence threshold', () => {
    const l: OcrLine[] = [{ text: 'w 100 g', confidence: 1 }, { text: 'Energia 250 kcal', confidence: 0.75 }];
    expect(parseNutritionTable(l).fields.kcal.status).toBe('review');
    expect(parseNutritionTable(l, { lowConfidence: 0.7 }).fields.kcal.status).toBe('ok');
  });
});

describe('parseNutritionTable — German/English labels', () => {
  it('reads Nährwerte', () => {
    const t = parseNutritionTable(lines('Nährwerte pro 100 g', 'Brennwert 2252 kJ / 539 kcal', 'Fett 30,9 g', 'Kohlenhydrate 57,5 g', 'davon Zucker 56,3 g', 'Eiweiß 6,3 g', 'Salz 0,107 g'));
    expect(t.fields.kcal.value).toBe(539);
    expect(t.fields.fat.value).toBe(30.9);
    expect(t.fields.sugars.value).toBe(56.3);
    expect(t.fields.protein.value).toBe(6.3);
    expect(t.fields.salt.value).toBe(0.107);
  });
});

describe('parseNutritionTable — portion column as a second table', () => {
  it('reads the „porcja” column of a two-column table', () => {
    const t = parseNutritionTable(lines(
      'Wartość odżywcza', 'w 100 g', 'w porcji 30 g', '%RWS*',
      'Wartość energetyczna 1554 kJ / 368 kcal 466 kJ / 110 kcal 6%',
      'Tłuszcz 6,5 g 2,0 g 3%',
      'Węglowodany 60 g 18 g 7%',
      'w tym cukry 1,2 g 0,4 g <1%',
      'Białko 13 g 3,9 g 8%',
      'Sól 0,02 g <0,01 g 0%',
    ));
    expect(t.fields.kcal.value).toBe(368);
    const p = t.portionTable!;
    expect(p.basis).toMatchObject({ unit: 'portion', amount: 1 });
    expect(p.fields.kcal.value).toBe(110);
    expect(p.fields.fat.value).toBe(2);
    expect(p.fields.carbs.value).toBe(18);
    expect(p.fields.protein.value).toBe(3.9);
    expect(p.fields.salt.value).toBe(0.01);
  });
  it('box-diet style label: per 100 g + per portion, no weight printed', () => {
    const t = parseNutritionTable(lines(
      'Wartość odżywcza 100 g Porcja',
      'Wartość energetyczna 142 kcal 497 kcal',
      'Tłuszcz 5,1 g 17,9 g',
      'Węglowodany 14 g 49 g',
      'Białko 9,6 g 33,6 g',
    ));
    expect(t.servingSize).toBeNull();
    expect(t.portionTable?.fields.kcal.value).toBe(497);
    expect(t.portionTable?.fields.protein.value).toBe(33.6);
    expect(impliedPortionSize(t)).toBe(350);
  });
  it('no portion table for a single-column label', () => {
    const t = parseNutritionTable(lines('w 100 g', 'Energia 250 kcal', 'Tłuszcz 12 g', 'Białko 32 g'));
    expect(t.portionTable ?? null).toBeNull();
  });
  it('a „porcji” line under a single-column header does not invent a second column', () => {
    const t = parseNutritionTable(lines('w 100 g', 'Opakowanie zawiera 10 porcji', 'Energia 250 kcal', 'Tłuszcz 12 g', 'Białko 32 g'));
    expect(t.fields.kcal).toMatchObject({ value: 250, status: 'ok' });
    expect(t.fields.protein).toMatchObject({ value: 32, status: 'ok' });
    expect(t.portionTable ?? null).toBeNull();
  });
});
