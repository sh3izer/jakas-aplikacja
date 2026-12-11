/**
 * Web / PWA implementation of the OCR module: Tesseract.js (WebAssembly)
 * with Polish + English models served from this app's own origin
 * (public/ocr). The photo never leaves the device.
 */
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { assetUrl } from '../../src/services/webBase';
import type { NativeOcrLine } from './index';

export type { NativeOcrLine } from './index';

export const isOcrAvailable = typeof window !== 'undefined' && typeof WebAssembly !== 'undefined';

/** Tesseract line confidence for clean print is typically 75–95. */
export const ocrConfidenceThreshold = 0.7;

let workerPromise: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker(['pol', 'eng'], 1, {
      workerPath: assetUrl('ocr/worker.min.js'),
      corePath: assetUrl('ocr/core'),
      langPath: assetUrl('ocr/lang'),
      gzip: false,
      cacheMethod: 'none', // the service worker caches the files
    })
      .then(async (w) => {
        // Automatic page segmentation (PSM 3) + keep column spacing: best
        // results on nutrition tables in our tests (src/__tests__/ocr.e2e.test.ts).
        await w.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' });
        return w;
      })
      .catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/** Downscale + grayscale on a canvas: faster and usually more accurate OCR. */
async function prepare(uri: string): Promise<string> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Nie można wczytać zdjęcia'));
    img.src = uri;
  });
  const max = 2200;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return uri;
  ctx.filter = 'grayscale(1) contrast(1.25)';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

export async function recognizeText(uri: string): Promise<NativeOcrLine[]> {
  const worker = await getWorker();
  const image = await prepare(uri);
  const { data } = await worker.recognize(image, {}, { blocks: true, text: false });
  const lines: NativeOcrLine[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const text = line.text.trim();
        if (!text) continue;
        lines.push({
          text,
          confidence: Math.max(0, Math.min(1, line.confidence / 100)),
          x: line.bbox.x0,
          y: line.bbox.y0,
          width: line.bbox.x1 - line.bbox.x0,
          height: line.bbox.y1 - line.bbox.y0,
        });
      }
    }
  }
  return lines;
}
