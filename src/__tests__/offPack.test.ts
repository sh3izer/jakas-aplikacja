import { columnIndex, recordToOff, rowToRecord, shardOf } from '../core/offPack';
import { mapOffProduct } from '../core/off';

const header = ['code', 'product_name', 'brands', 'quantity', 'countries_tags', 'nutrition_data_per', 'energy-kj_100g', 'energy-kcal_100g', 'fat_100g', 'carbohydrates_100g', 'sugars_100g', 'fiber_100g', 'proteins_100g', 'salt_100g', 'sodium_100g'];
const idx = columnIndex(header);
const row = (o: Record<string, string>) => header.map((h) => o[h] ?? '');

describe('Open Food Facts offline pack', () => {
  it('keeps Polish products and maps them like the online API', () => {
    const hit = rowToRecord(row({ code: '5900259000804', product_name: 'Granola  testowa', brands: 'Marka A,Marka B', quantity: '500 g', countries_tags: 'en:germany,en:poland', 'energy-kcal_100g': '368', fat_100g: '6.5', carbohydrates_100g: '60', sugars_100g: '1.2', fiber_100g: '9.8', proteins_100g: '13', salt_100g: '0.02' }), idx);
    expect(hit).not.toBeNull();
    const [code, rec] = hit!;
    const p = mapOffProduct(recordToOff(code, rec))!;
    expect(p).toMatchObject({ id: 'off:5900259000804', name: 'Granola testowa', brand: 'Marka A', unit: 'g', status: 'community' });
    expect(p.nutrients).toEqual({ kcal: 368, protein: 13, carbs: 60, sugars: 1.2, fat: 6.5, fiber: 9.8, salt: 0.02 });
    expect(p.servings).toEqual([{ label: 'opakowanie (500 g)', size: 500 }]);
  });

  it('handles kJ only, sodium only and ml products', () => {
    const [code, rec] = rowToRecord(row({ code: '5901234123457', product_name: 'Sok', quantity: '1 l', countries_tags: 'en:poland', nutrition_data_per: '100ml', 'energy-kj_100g': '190', carbohydrates_100g: '11', sodium_100g: '0.004' }), idx)!;
    const p = mapOffProduct(recordToOff(code, rec))!;
    expect(p.unit).toBe('ml');
    expect(p.servings).toEqual([{ label: 'opakowanie (1 l)', size: 1000 }]);
    expect(p.nutrients.kcal).toBeCloseTo(45.4, 1);
    expect(p.nutrients.salt).toBe(0.01);
    expect(p.nutrients.protein).toBeNull(); // missing stays missing, never 0
    expect(p.status).toBe('unverified');
  });

  it('skips products not sold in Poland, without a name or energy, or with impossible energy', () => {
    expect(rowToRecord(row({ code: '3017620422003', product_name: 'X', countries_tags: 'en:france', 'energy-kcal_100g': '539' }), idx)).toBeNull();
    expect(rowToRecord(row({ code: '5900259000804', product_name: '', countries_tags: 'en:poland', 'energy-kcal_100g': '100' }), idx)).toBeNull();
    expect(rowToRecord(row({ code: '5900259000804', product_name: 'Bez energii', countries_tags: 'en:poland' }), idx)).toBeNull();
    expect(rowToRecord(row({ code: '5900259000804', product_name: 'Zła', countries_tags: 'en:poland', 'energy-kcal_100g': '9900' }), idx)).toBeNull();
    expect(rowToRecord(row({ code: '12', product_name: 'Krótki', countries_tags: 'en:poland', 'energy-kcal_100g': '100' }), idx)).toBeNull();
  });

  it('accepts a Polish GS1 prefix without the country tag and normalises UPC-A', () => {
    expect(rowToRecord(row({ code: '5900259000804', product_name: 'PL', 'energy-kcal_100g': '100' }), idx)?.[0]).toBe('5900259000804');
    expect(rowToRecord(row({ code: '036000291452', product_name: 'UPC', countries_tags: 'en:poland', 'energy-kcal_100g': '100' }), idx)?.[0]).toBe('0036000291452');
  });

  it('shards by the last two digits', () => {
    expect(shardOf('5900259000804')).toBe('04');
    expect(shardOf('96385074')).toBe('74');
  });
});
