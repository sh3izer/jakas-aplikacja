import { parsePastedTable } from '../core/ocr/pastedText';

const expected = { kcal: 368, fat: 6.5, carbs: 60, sugars: 1.2, fiber: 9.8, protein: 13, salt: 0.02 };

function values(text: string) {
  const t = parsePastedTable(text);
  return { t, v: Object.fromEntries(Object.entries(t.fields).map(([k, f]) => [k, f.value])) };
}

describe('pasted Live Text', () => {
  it('rows layout', () => {
    const { t, v } = values(`Wartość odżywcza w 100 g porcja 30 g
Wartość energetyczna 1554 kJ/368 kcal 466 kJ/110 kcal
Tłuszcz 6,5 g 2,0 g
w tym kwasy tłuszczowe nasycone 1,1 g 0,3 g
Węglowodany 60 g 18 g
w tym cukry 1,2 g 0,4 g
Błonnik 9,8 g 2,9 g
Białko 13 g 3,9 g
Sól 0,02 g 0,01 g`);
    expect(t.layout).toBe('rows');
    expect(t.basis.unit).toBe('g');
    expect(v).toEqual(expected);
    expect(t.fields.protein.status).toBe('ok');
    expect(t.servingSize).toBe(30);
  });

  it('cells layout (one cell per line, row by row)', () => {
    const { t, v } = values(`Wartość odżywcza
w 100 g
porcja 30 g
Wartość energetyczna
1554 kJ
368 kcal
466 kJ
110 kcal
Tłuszcz
6,5 g
2,0 g
w tym kwasy tłuszczowe nasycone
1,1 g
0,3 g
Węglowodany
60 g
18 g
w tym cukry
1,2 g
0,4 g
Błonnik
9,8 g
2,9 g
Białko
13 g
3,9 g
Sól
0,02 g
0,01 g`);
    expect(t.layout).toBe('cells');
    expect(v).toEqual(expected);
  });

  it('columns layout: values paired by order and always flagged', () => {
    const { t, v } = values(`Wartość odżywcza
Wartość energetyczna
Tłuszcz
w tym kwasy tłuszczowe nasycone
Węglowodany
w tym cukry
Błonnik
Białko
Sól
w 100 g
1554 kJ/368 kcal
6,5 g
1,1 g
60 g
1,2 g
9,8 g
13 g
0,02 g`);
    expect(t.layout).toBe('columns');
    expect(t.basis.unit).toBe('g');
    expect(v).toEqual(expected);
    expect(Object.values(t.fields).filter((f) => f.value != null).every((f) => f.status === 'review')).toBe(true);
  });

  it('columns layout with two value columns separated by headers', () => {
    const { t, v } = values(`Wartość energetyczna
Tłuszcz
Węglowodany
w tym cukry
Białko
Sól
w 100 g
1046 kJ / 250 kcal
12 g
3,5 g
3,5 g
32 g
1,6 g
porcja 50 g
523 kJ / 125 kcal
6 g
1,8 g
1,8 g
16 g
0,8 g`);
    expect(t.layout).toBe('columns');
    expect(v).toMatchObject({ kcal: 250, fat: 12, carbs: 3.5, sugars: 3.5, protein: 32, salt: 1.6 });
  });

  it('drink per 100 ml, rows', () => {
    const { t, v } = values(`Informacja żywieniowa 100 ml
Energia 180 kJ / 42 kcal
Tłuszcz 0 g
Węglowodany 10,6 g
w tym cukry 10,6 g
Białko 0 g
Sól 0 g`);
    expect(t.basis.unit).toBe('ml');
    expect(v.kcal).toBe(42);
    expect(v.sugars).toBe(10.6);
  });

  it('garbage text finds nothing', () => {
    const { v } = values('Lorem ipsum\nkup teraz\n');
    expect(Object.values(v).every((x) => x == null)).toBe(true);
  });
});
