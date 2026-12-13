/**
 * PWA: sends a downscaled photo of the nutrition table to the server function
 * (netlify/functions/scan-label.mts), which asks an AI vision model to read it.
 * The answer is validated here again; it is never saved without the user's
 * confirmation on the review screen.
 */
import { type AiLabel, validateAiLabel } from '../core/ocr/labelAi';

export const aiScanSupported = true;
const ENDPOINT = '/.netlify/functions/scan-label';

let statusPromise: Promise<boolean> | null = null;
let provider: string | null = null;

/** Which AI provider the server uses ("gemini" / "anthropic"), once known. */
export const aiScanProvider = () => provider;

/** Whether the server has an API key and access code configured (cached per session). */
export function aiScanEnabledOnServer(force = false): Promise<boolean> {
  if (!statusPromise || force) {
    statusPromise = fetch(ENDPOINT, { method: 'GET', cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) return false;
        const body = await r.json();
        provider = typeof body.provider === 'string' ? body.provider : null;
        return !!body.enabled;
      })
      .catch(() => {
        statusPromise = null; // offline: ask again next time
        return false;
      });
  }
  return statusPromise;
}

/** Longest side 1600 px, JPEG — plenty for printed text, small to upload. */
async function toJpegBase64(uri: string): Promise<string> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Nie można wczytać zdjęcia'));
    img.src = uri;
  });
  const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Nie można przetworzyć zdjęcia');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export async function scanLabelWithAi(uri: string, code: string): Promise<AiLabel> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Brak internetu — odczyt AI wymaga połączenia.');
  const image = await toJpegBase64(uri);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image, mediaType: 'image/jpeg', code }),
      signal: ctrl.signal,
    });
  } catch {
    throw new Error(ctrl.signal.aborted ? 'Serwer nie odpowiedział na czas.' : 'Nie udało się połączyć z serwerem.');
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Błąd serwera (${res.status})`);
  return validateAiLabel(body?.label);
}
