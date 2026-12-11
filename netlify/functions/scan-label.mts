/**
 * Netlify Function: reads a nutrition-label photo with Claude (vision) and
 * returns the values as JSON (see src/core/ocr/labelAi.ts).
 *
 *   GET  /.netlify/functions/scan-label  → { enabled }   (is it configured?)
 *   POST /.netlify/functions/scan-label  { image, mediaType, code } → { label }
 *
 * Environment variables (Netlify → Site configuration → Environment variables):
 *   ANTHROPIC_API_KEY  – required; key from console.anthropic.com
 *   KES_ACCESS_CODE    – required; a password the app sends, so strangers who
 *                        find the URL cannot spend your API credit
 *   KES_SCAN_MODEL     – optional; model id (default claude-opus-5-5)
 *
 * The photo is sent to Anthropic only for this one request; nothing is stored
 * here. Values are never saved without the user confirming them in the app.
 */
import Anthropic from '@anthropic-ai/sdk';
import { timingSafeEqual } from 'node:crypto';
import { AI_LABEL_PROMPT, AI_LABEL_SCHEMA, validateAiLabel } from '../../src/core/ocr/labelAi';

const DEFAULT_MODEL = 'claude-opus-5-5';
const MAX_IMAGE_BASE64 = 4_500_000; // ~3.3 MB of JPEG; the app sends ~0.3–1 MB
const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export default async (req: Request): Promise<Response> => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const accessCode = process.env.KES_ACCESS_CODE;
  const enabled = !!apiKey && !!accessCode;

  if (req.method === 'GET') return json(200, { enabled });
  if (req.method !== 'POST') return json(405, { error: 'Metoda niedozwolona' });
  if (!enabled) return json(503, { error: 'Skanowanie AI nie jest skonfigurowane na serwerze (brak ANTHROPIC_API_KEY lub KES_ACCESS_CODE).' });

  let body: { image?: unknown; mediaType?: unknown; code?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Nieprawidłowe żądanie' });
  }
  if (typeof body.code !== 'string' || !sameSecret(body.code, accessCode!)) return json(401, { error: 'Nieprawidłowy kod dostępu' });
  const mediaType = typeof body.mediaType === 'string' && MEDIA_TYPES.has(body.mediaType) ? body.mediaType : null;
  if (!mediaType || typeof body.image !== 'string' || body.image.length < 100) return json(400, { error: 'Brak zdjęcia' });
  if (body.image.length > MAX_IMAGE_BASE64) return json(413, { error: 'Zdjęcie jest za duże' });

  const model = process.env.KES_SCAN_MODEL || DEFAULT_MODEL;
  const client = new Anthropic({ apiKey, timeout: 50_000, maxRetries: 1 });
  try {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      // Transcribing printed numbers needs little reasoning; low effort keeps it fast.
      output_config: { effort: 'low', format: { type: 'json_schema', schema: AI_LABEL_SCHEMA } },
      // If the default model declines, the API retries on its recommended fallback.
      ...(model === DEFAULT_MODEL ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType as 'image/jpeg', data: body.image } },
            { type: 'text', text: AI_LABEL_PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') return json(422, { error: 'Model odmówił odczytu tego zdjęcia.' });
    if (response.stop_reason === 'max_tokens') return json(502, { error: 'Odpowiedź modelu została ucięta.' });
    const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const label = validateAiLabel(JSON.parse(text));
    return json(200, { label });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json(502, { error: 'Klucz ANTHROPIC_API_KEY jest nieprawidłowy.' });
    if (e instanceof Anthropic.PermissionDeniedError) return json(502, { error: 'Klucz API nie ma dostępu do modelu albo brak środków na koncie Anthropic.' });
    if (e instanceof Anthropic.RateLimitError) return json(429, { error: 'Za dużo zapytań — spróbuj za chwilę.' });
    if (e instanceof Anthropic.BadRequestError) return json(502, { error: `Błąd zapytania do modelu: ${e.message}` });
    if (e instanceof Anthropic.APIConnectionTimeoutError) return json(504, { error: 'Model nie odpowiedział na czas.' });
    if (e instanceof Anthropic.APIError) return json(502, { error: `Błąd API (${e.status ?? '?'})` });
    if (e instanceof SyntaxError) return json(502, { error: 'Nieczytelna odpowiedź modelu.' });
    return json(500, { error: e instanceof Error ? e.message : 'Nieznany błąd' });
  }
};
