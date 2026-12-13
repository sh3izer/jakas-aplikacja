import { isValidBarcode, mapOffProduct, normalizeBarcode } from '../core/off';

describe('barcodes', () => {
  it('validates EAN-13, EAN-8 and UPC-A check digits', () => {
    expect(isValidBarcode('5449000131805')).toBe(true); // EAN-13
    expect(isValidBarcode('5449000131806')).toBe(false);
    expect(isValidBarcode('96385074')).toBe(true); // EAN-8
    expect(isValidBarcode('96385075')).toBe(false);
    expect(isValidBarcode('036000291452')).toBe(true); // UPC-A
    expect(isValidBarcode('abc')).toBe(false);
  });
  it('normalises UPC-A to EAN-13', () => {
    expect(normalizeBarcode('036000291452')).toBe('0036000291452');
    expect(normalizeBarcode(' 5449000131805 ')).toBe('5449000131805');
  });
});

describe('mapOffProduct', () => {
  it('maps per-100 values, prefers Polish name, detects ml', () => {
    const p = mapOffProduct({
      code: '5449000131805', product_name: 'Coke Zero', product_name_pl: 'Coca-Cola Zero', brands: 'Coca-Cola, The Coca-Cola Company',
      quantity: '330 ml', serving_quantity: '330', serving_size: '330 ml',
      nutriments: { 'energy-kcal_100g': 0.2, proteins_100g: 0, carbohydrates_100g: 0, sugars_100g: 0, fat_100g: 0, salt_100g: 0.02 },
    })!;
    expect(p.name).toBe('Coca-Cola Zero');
    expect(p.brand).toBe('Coca-Cola');
    expect(p.unit).toBe('ml');
    expect(p.refAmount).toBe(100);
    expect(p.nutrients.kcal).toBe(0.2);
    expect(p.nutrients.fiber).toBeNull();
    expect(p.status).toBe('community');
    expect(p.servings.some((x) => x.label.startsWith('porcja'))).toBe(false); // OFF serving suggestions are not offered
    expect(p.servings[0]).toEqual({ label: 'opakowanie (330 ml)', size: 330 });
  });
  it('falls back to kJ and sodium, marks incomplete products unverified', () => {
    const p = mapOffProduct({ code: '96385074', product_name: 'X', nutriments: { 'energy-kj_100g': 418.4, sodium_100g: 0.4 } })!;
    expect(p.nutrients.kcal).toBe(100);
    expect(p.nutrients.salt).toBe(1);
    expect(p.status).toBe('unverified');
  });
  it('returns null without a name', () => {
    expect(mapOffProduct({ code: '1' })).toBeNull();
  });
});
