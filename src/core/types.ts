import type { BasisUnit, Nutrients, Serving } from './nutrition';

export type ProductSource = 'user' | 'off' | 'fastfood' | 'ocr' | 'generic';

/**
 * - verified:   official source (manufacturer / restaurant) with date
 * - community:  crowd-sourced database (Open Food Facts)
 * - user:       entered or confirmed by the user
 * - unverified: values missing or not confirmed — shown with a warning
 */
export type ProductStatus = 'verified' | 'community' | 'user' | 'unverified';

export interface Product {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  source: ProductSource;
  status: ProductStatus;
  unit: BasisUnit;
  /** Reference amount the nutrients relate to (100 g/ml or 1 portion). */
  refAmount: number;
  nutrients: Nutrients;
  servings: Serving[];
  sourceUrl: string | null;
  verifiedAt: string | null;
  favorite: boolean;
  /** Set when the user edited a catalogue product (updates won't overwrite it). */
  userModified: boolean;
  lastUsedAt: number | null;
  createdAt: number;
  updatedAt: number;
  /**
   * Glycemic index entered by the user (0–100). null = cleared/unknown;
   * undefined = not touched (an upsert then keeps the stored value).
   */
  gi?: number | null;
}

export interface Entry {
  id: string;
  day: string;
  productId: string | null;
  name: string;
  brand: string | null;
  /** Snapshot of the product's reference values at the time of adding. */
  unit: BasisUnit;
  refAmount: number;
  ref: Nutrients;
  /** Eaten quantity in the basis unit (g / ml / portions). */
  quantity: number;
  /** Optional: how the user expressed the quantity ("2 × kromka"). */
  servingLabel: string | null;
  servingCount: number | null;
  groupId: string | null;
  groupName: string | null;
  createdAt: number;
  /** Snapshot of the product's glycemic index, if known. */
  gi?: number | null;
}

export interface Meal {
  id: string;
  name: string;
  createdAt: number;
  items: MealItem[];
}

export interface MealItem {
  id: string;
  productId: string;
  quantity: number;
  servingLabel: string | null;
  servingCount: number | null;
  /** Joined product (may be null if the product was deleted). */
  product?: Product | null;
}

export function newId(prefix = ''): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `${prefix}${Date.now().toString(36)}${rnd}`;
}
