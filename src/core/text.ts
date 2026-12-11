/** Lowercase, remove diacritics (incl. Polish ł) and collapse whitespace. */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

/** Split a query into tokens usable with SQL LIKE (escaped). */
export function searchTokens(q: string): string[] {
  return normalizeSearch(q)
    .split(' ')
    .filter(Boolean)
    .slice(0, 6);
}
