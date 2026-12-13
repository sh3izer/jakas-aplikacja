/**
 * Open Food Facts client. Free, open database — no API key needed.
 * OFF asks clients to identify themselves with a User-Agent.
 * Results are cached in the local database, so a product scanned once works
 * offline afterwards.
 */
import { Platform } from 'react-native';
import { mapOffProduct, normalizeBarcode, type OffProduct } from '../core/off';
import type { Product } from '../core/types';

const BASE = 'https://world.openfoodfacts.org';
const SEARCH = 'https://search.openfoodfacts.org/search';
const FIELDS = 'code,product_name,product_name_pl,generic_name_pl,brands,quantity,serving_size,serving_quantity,nutrition_data_per,nutriments';
// Browsers do not allow a custom User-Agent (it would also trigger a CORS preflight).
const HEADERS: Record<string, string> = Platform.OS === 'web' ? { Accept: 'application/json' } : { 'User-Agent': 'Kes/1.0 (iOS; calorie counter)', Accept: 'application/json' };

export class OffError extends Error {
  constructor(message: string, public readonly kind: 'network' | 'not_found' | 'server') {
    super(message);
  }
}

async function getJson(url: string, timeoutMs = 8000): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (res.status === 404) throw new OffError('Nie znaleziono produktu', 'not_found');
    if (!res.ok) throw new OffError(`Serwer Open Food Facts odpowiedział błędem (${res.status})`, 'server');
    return await res.json();
  } catch (e) {
    if (e instanceof OffError) throw e;
    throw new OffError('Brak połączenia z internetem lub serwer nie odpowiada', 'network');
  } finally {
    clearTimeout(t);
  }
}

export async function fetchByBarcode(rawCode: string, timeoutMs = 8000): Promise<Product | null> {
  const code = normalizeBarcode(rawCode);
  try {
    const json = await getJson(`${BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}&lc=pl`, timeoutMs);
    if (!json || json.status === 0 || !json.product) return null;
    return mapOffProduct({ ...(json.product as OffProduct), code });
  } catch (e) {
    if (e instanceof OffError && e.kind === 'not_found') return null;
    throw e;
  }
}

export async function searchOff(query: string, limit = 20): Promise<Product[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  let hits: OffProduct[] = [];
  try {
    const json = await getJson(`${SEARCH}?q=${encodeURIComponent(q)}&page_size=${limit}&langs=pl,en&fields=${FIELDS}`);
    hits = Array.isArray(json?.hits) ? json.hits : [];
  } catch {
    // Fallback to the classic search endpoint.
    const json = await getJson(`${BASE}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=${limit}&fields=${FIELDS}&lc=pl`);
    hits = Array.isArray(json?.products) ? json.products : [];
  }
  return hits
    .map((h) => mapOffProduct(h))
    .filter((p): p is Product => !!p && p.nutrients.kcal != null && !!p.barcode);
}
