/**
 * In-memory hand-off between screens for data that does not belong in URL
 * params (OCR results, meal drafts).
 */
import type { ParsedTable } from '../core/ocr/parseNutritionTable';
import type { Product } from '../core/types';

export interface MealDraftItem {
  key: string;
  product: Product;
  quantity: number;
  servingLabel: string | null;
  servingCount: number | null;
}

export interface MealDraft {
  id?: string;
  name: string;
  items: MealDraftItem[];
}

let pendingOcr: { table: ParsedTable; barcode?: string; barcodeFromPhoto?: boolean } | null = null;
export const setPendingOcr = (v: typeof pendingOcr) => (pendingOcr = v);
export const takePendingOcr = () => {
  const v = pendingOcr;
  pendingOcr = null;
  return v;
};

/** Barcode chosen on the scanner in "pick" mode, read back by the product form. */
let pickedBarcode: string | null = null;
export const setPickedBarcode = (code: string | null) => (pickedBarcode = code);
export const takePickedBarcode = () => {
  const v = pickedBarcode;
  pickedBarcode = null;
  return v;
};

let mealDraft: MealDraft | null = null;
const mealListeners = new Set<() => void>();
export const getMealDraft = () => mealDraft;
export const setMealDraft = (d: MealDraft | null) => {
  mealDraft = d;
  mealListeners.forEach((l) => l());
};
export const subscribeMealDraft = (l: () => void) => {
  mealListeners.add(l);
  return () => {
    mealListeners.delete(l);
  };
};

/** Products fetched from the network but not yet stored locally. */
const transient = new Map<string, Product>();
export const rememberProduct = (p: Product) => transient.set(p.id, p);
export const recallProduct = (id: string) => transient.get(id) ?? null;
