import catalog from '../../data/fastfood/pl.json';
import { FastFoodCatalog, FastFoodItem, isAvailable, staleItems, validateCatalog } from '../core/fastfood/validate';
import { fastFoodToProduct } from '../core/fastfood/toProduct';

const base: FastFoodItem = {
  id: 'x', chain: 'Test', name: 'Burger', portion_g: null, per_portion: null, per_100g: null,
  status: 'unverified', source: null, source_url: null, verified_at: null,
};
const n = (kcal: number) => ({ kcal, protein: 10, carbs: 20, sugars: 5, fat: 10, fiber: 1, salt: 1 });

describe('bundled catalogue', () => {
  it('is valid', () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });
  it('contains no invented values: unverified items have no nutrition', () => {
    for (const it of (catalog as FastFoodCatalog).items) {
      if (it.status === 'unverified') {
        expect(it.per_portion).toBeNull();
        expect(it.per_100g).toBeNull();
      } else {
        expect(it.source_url).toMatch(/^https:/);
      }
    }
  });
});

describe('validateCatalog', () => {
  const cat = (items: FastFoodItem[]) => ({ schema: 1, version: 2, updated_at: '2026-12-11', market: 'PL', items });
  it('requires source for verified items', () => {
    const errs = validateCatalog(cat([{ ...base, status: 'verified', per_portion: n(500) }]));
    expect(errs.map((e) => e.path)).toEqual(expect.arrayContaining(['$.items[0].source_url', '$.items[0].verified_at']));
  });
  it('rejects duplicates, negatives and sugars > carbs', () => {
    const errs = validateCatalog(cat([
      { ...base, per_portion: { ...n(1), fat: -1 } },
      { ...base, per_portion: { ...n(1), sugars: 50 } },
    ]));
    expect(errs.some((e) => /duplicate/.test(e.message))).toBe(true);
    expect(errs.some((e) => e.path.endsWith('.fat'))).toBe(true);
    expect(errs.some((e) => /sugars/.test(e.message))).toBe(true);
  });
  it('accepts a correct verified item', () => {
    expect(validateCatalog(cat([{ ...base, status: 'verified', per_portion: n(500), portion_g: 250, source: 'oficjalna tabela', source_url: 'https://example.com/a.pdf', verified_at: '2026-12-01' }]))).toEqual([]);
  });
});

describe('helpers', () => {
  it('finds stale items', () => {
    const c = { schema: 1, version: 1, updated_at: '2026-12-11', market: 'PL', items: [
      { ...base, id: 'a', verified_at: '2026-12-01' }, { ...base, id: 'b', verified_at: '2026-01-01' }, { ...base, id: 'c' },
    ] } as FastFoodCatalog;
    expect(staleItems(c, '2026-12-11').map((i) => i.id)).toEqual(['b', 'c']);
  });
  it('checks seasonal availability', () => {
    const it = { ...base, available_from: '2026-11-01', available_to: '2026-12-31' };
    expect(isAvailable(it, '2026-12-11')).toBe(true);
    expect(isAvailable(it, '2027-01-01')).toBe(false);
  });
  it('maps per-portion items to portion products and per-100g to grams', () => {
    const p1 = fastFoodToProduct({ ...base, status: 'verified', per_portion: n(600), source_url: 'https://e.com', verified_at: '2026-12-01' });
    expect(p1).toMatchObject({ unit: 'portion', refAmount: 1, status: 'verified' });
    expect(p1.nutrients.kcal).toBe(600);
    const p2 = fastFoodToProduct({ ...base, per_100g: n(250), portion_g: 200 });
    expect(p2).toMatchObject({ unit: 'g', refAmount: 100, status: 'unverified' });
    expect(p2.servings).toEqual([{ label: 'porcja (200 g)', size: 200 }]);
    const p3 = fastFoodToProduct(base);
    expect(p3.nutrients.kcal).toBeNull();
  });
});
