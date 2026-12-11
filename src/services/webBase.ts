/**
 * Base path the PWA is served from ("" for a domain root, "/repo" for a
 * GitHub Pages project site). Set EXPO_PUBLIC_BASE_PATH at build time.
 */
export const BASE_PATH = (process.env.EXPO_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '');

export function assetUrl(path: string): string {
  const origin = typeof location !== 'undefined' ? location.origin : '';
  return `${origin}${BASE_PATH}/${path.replace(/^\//, '')}`;
}
