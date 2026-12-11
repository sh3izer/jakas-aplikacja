/**
 * PWA bootstrap:
 *  - barcode scanning: Safari has no native BarcodeDetector, expo-camera then
 *    uses the `barcode-detector` polyfill (ZXing/WebAssembly). We point it to
 *    the .wasm served by this app instead of a public CDN (offline + privacy).
 *  - registers the service worker (offline support), production builds only.
 */
import { setZXingModuleOverrides } from 'barcode-detector';
import { assetUrl } from './webBase';

let done = false;

export function initPlatform(): void {
  if (done || typeof window === 'undefined') return;
  done = true;
  setZXingModuleOverrides({
    locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? assetUrl(`zxing/${path}`) : prefix + path),
  });
  if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
    navigator.serviceWorker.register(assetUrl('sw.js')).catch((e) => console.warn('Service worker', e));
  }
}
