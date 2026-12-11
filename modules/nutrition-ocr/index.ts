import { requireOptionalNativeModule } from 'expo';

export interface NativeOcrLine {
  text: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface NutritionOcrNative {
  recognizeAsync(uri: string): Promise<NativeOcrLine[]>;
}

/** `null` when the native module is not compiled in (Expo Go, Android, web). */
const native = requireOptionalNativeModule<NutritionOcrNative>('NutritionOcr');

export const isOcrAvailable = native != null;

/** Apple Vision reports 0.3 / 0.5 / 1.0 — anything below 0.8 is doubtful. */
export const ocrConfidenceThreshold = 0.8;

export async function recognizeText(uri: string): Promise<NativeOcrLine[]> {
  if (!native) {
    throw new Error('Rozpoznawanie tekstu wymaga buildu aplikacji na iOS (nie działa w Expo Go).');
  }
  return native.recognizeAsync(uri);
}
