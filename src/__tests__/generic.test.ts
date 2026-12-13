import { createTestDb } from './helpers/nodeDb';
import { migrate } from '../db/schema';
import { Repo } from '../db/repo';
import { type GenericCatalog, genericToProduct, validateGeneric } from '../core/generic';
import { emptyNutrients } from '../core/nutrition';
import bundled from '../../data/generic/pl.json';

// Values here are test fixtures only — real ones come from USDA via scripts/build-generic.mts.
const catalog: GenericCatalog = {
  schema: 1, version: 20261213, updated_at: '2026-12-13', source: 'USDA', license: 'CC0',
  items: [
    { id: 'cebula', name: 'Cebula', aliases: ['biała'], fdcId: 1, usda: 'Onions, raw', nutrients: { ...emptyNutrients(), kcal: 40, carbs: 7.6, fiber: 1.7 }, piece: { label: 'średnia sztuka', size: 110 } },
    { id: 'jablko', name: 'Jabłko', fdcId: 2, usda: 'Apples, raw, with skin', nutrients: { ...emptyNutrients(), kcal: 52 } },
  ],
};

describe('generic foods (USDA)', () => {
  it('bundled catalogue is valid', () => {
    expect(validateGeneric(bundled as GenericCatalog)).toEqual([]);
  });

  it('rejects impossible values', () => {
    const bad = { ...catalog, items: [{ ...catalog.items[0], nutrients: { ...emptyNutrients(), kcal: 4000 } }] };
    expect(validateGeneric(bad).length).toBeGreaterThan(0);
  });

  it('maps to a product with a typical piece and the USDA source', () => {
    const p = genericToProduct(catalog.items[0], catalog);
    expect(p).toMatchObject({ id: 'gen:cebula', source: 'generic', status: 'verified', unit: 'g', refAmount: 100 });
    expect(p.servings).toEqual([{ label: 'średnia sztuka', size: 110 }]);
    expect(p.sourceUrl).toContain('fdc.nal.usda.gov');
    expect(p.nutrients.protein).toBeNull(); // missing stays missing
  });

  it('is searchable without Polish characters and ranked first; user edits are kept on resync', async () => {
    const db = createTestDb();
    await migrate(db);
    const repo = new Repo(db);
    await repo.upsertProduct({ ...genericToProduct(catalog.items[1], catalog), id: 'off:1', name: 'Cebula prażona chrupiąca', source: 'off', status: 'community' });
    await repo.syncGeneric(catalog);
    expect((await repo.searchProducts('cebula'))[0].id).toBe('gen:cebula');
    expect((await repo.searchProducts('jablko'))[0].name).toBe('Jabłko');
    await repo.upsertProduct({ ...(await repo.getProduct('gen:jablko'))!, nutrients: { ...emptyNutrients(), kcal: 60 }, userModified: true });
    await repo.syncGeneric({ ...catalog, version: catalog.version + 1 });
    expect((await repo.getProduct('gen:jablko'))!.nutrients.kcal).toBe(60);
    expect(await repo.getSetting('generic.version')).toBe(catalog.version + 1);
  });
});
