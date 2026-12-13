/**
 * Basic foods (vegetables, fruit, grains, …) — data/generic/pl.json, built by
 * scripts/build-generic.mts from USDA FoodData Central (public domain).
 * Average values per 100 g; carbohydrates without fibre (as on EU labels).
 */
import { NUTRIENT_KEYS, type Nutrients, isFiniteNumber } from './nutrition';
import type { Product } from './types';

export interface GenericItem {
  id: string;
  name: string;
  aliases?: string[];
  fdcId: number;
  usda: string;
  nutrients: Nutrients;
  piece?: { label: string; size: number };
}

export interface GenericCatalog {
  schema: number;
  version: number;
  updated_at: string;
  source: string;
  license: string;
  items: GenericItem[];
}

/** Problems that make the catalogue unusable (empty list = OK). */
export function validateGeneric(c: GenericCatalog): string[] {
  const errors: string[] = [];
  if (c?.schema !== 1 || !Array.isArray(c.items)) return ['Nieprawidłowy format'];
  const ids = new Set<string>();
  for (const it of c.items) {
    if (!it.id || ids.has(it.id)) errors.push(`Zduplikowane lub puste id: ${it.id}`);
    ids.add(it.id);
    if (!it.name?.trim()) errors.push(`${it.id}: brak nazwy`);
    if (!isFiniteNumber(it.nutrients?.kcal) || it.nutrients.kcal < 0 || it.nutrients.kcal > 900) errors.push(`${it.id}: nieprawidłowe kcal`);
    for (const k of NUTRIENT_KEYS) {
      const v = it.nutrients?.[k];
      if (v != null && (!isFiniteNumber(v) || v < 0 || (k !== 'kcal' && v > 100))) errors.push(`${it.id}: nieprawidłowa wartość ${k}`);
    }
  }
  return errors;
}

export function genericToProduct(it: GenericItem, c: GenericCatalog, now = Date.now()): Product {
  return {
    id: `gen:${it.id}`,
    name: it.name,
    brand: null,
    barcode: null,
    source: 'generic',
    status: 'verified',
    unit: 'g',
    refAmount: 100,
    nutrients: { ...it.nutrients },
    servings: it.piece ? [{ label: it.piece.label, size: it.piece.size }] : [],
    sourceUrl: `https://fdc.nal.usda.gov/food-details/${it.fdcId}/nutrients`,
    verifiedAt: c.updated_at || null,
    favorite: false,
    userModified: false,
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export const genericKeywords = (it: GenericItem) => [it.name, ...(it.aliases ?? [])].join(' ');
