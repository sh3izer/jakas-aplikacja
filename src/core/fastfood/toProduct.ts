import { Nutrients, emptyNutrients } from '../nutrition';
import type { Product } from '../types';
import type { FastFoodItem, FastFoodNutrition } from './validate';

const copy = (n: FastFoodNutrition): Nutrients => ({ ...emptyNutrients(), ...n });
const hasCore = (n: FastFoodNutrition | null) => !!n && [n.kcal, n.protein, n.carbs, n.fat].every((v) => typeof v === 'number');

/**
 * Converts a catalogue item to a Product. Values are taken exactly as
 * published — per 100 g if available, otherwise per portion. Nothing is
 * derived or estimated.
 */
export function fastFoodToProduct(it: FastFoodItem, now = Date.now()): Product {
  let unit: Product['unit'] = 'portion';
  let refAmount = 1;
  let nutrients = emptyNutrients();
  const servings: Product['servings'] = [];
  if (hasCore(it.per_100g)) {
    unit = 'g';
    refAmount = 100;
    nutrients = copy(it.per_100g!);
    if (it.portion_g) servings.push({ label: `porcja (${it.portion_g} g)`, size: it.portion_g });
  } else if (it.per_portion) {
    nutrients = copy(it.per_portion);
  }
  const complete = [nutrients.kcal, nutrients.protein, nutrients.carbs, nutrients.fat].every((v) => typeof v === 'number');
  return {
    id: `ff:${it.id}`,
    name: it.name,
    brand: it.chain,
    barcode: null,
    source: 'fastfood',
    status: it.status === 'verified' && complete ? 'verified' : 'unverified',
    unit,
    refAmount,
    nutrients,
    servings,
    sourceUrl: it.source_url,
    verifiedAt: it.verified_at,
    favorite: false,
    userModified: false,
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** Search keywords: chain + name + aliases, lowercase and without diacritics. */
export function fastFoodKeywords(it: FastFoodItem): string {
  return [it.chain, it.name, ...(it.aliases ?? []), it.category ?? ''].join(' ');
}
