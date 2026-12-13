/**
 * AI label scanning goes through the PWA's own server function, so it is only
 * wired up in the web build (labelScan.web.ts). Native builds use Apple Vision.
 */
import type { AiLabel } from '../core/ocr/labelAi';

export const aiScanSupported = false;
export const aiScanProvider = (): string | null => null;

export async function aiScanEnabledOnServer(_force = false): Promise<boolean> {
  return false;
}

export async function scanLabelWithAi(_uri: string, _code: string): Promise<AiLabel> {
  throw new Error('Skanowanie AI jest dostępne tylko w wersji PWA.');
}
