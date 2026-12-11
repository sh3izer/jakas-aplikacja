/**
 * Netlify Function: reads a nutrition-label photo with Claude (vision) and
 * returns the values as JSON (see src/core/ocr/labelAi.ts).
 *
 *   GET  /.netlify/functions/scan-label  → { enabled }   (is it configured?)
 *   POST /.netlify/functions/scan-label  { image, mediaType, code } → { label }
 *
 * Environment variables (Netlify → Site configuration → Environment variables):
 *   KES_ACCESS_CODE    – required; a password the app sends, so strangers who
 *                        find the URL cannot use up your quota / credit
 *   one model provider (if both are set, Anthropic is used):
 *   ANTHROPIC_API_KEY  – paid; key from console.anthropic.com
 *     KES_SCAN_MODEL   – optional; model id (default claude-opus-5-5)
 *   GEMINI_API_KEY     – free tier; key from aistudio.google.com
 *     GEMINI_MODEL     – optional; otherwise the newest "flash" model is picked
 *
 * The photo is sent to the provider only for this one request; nothing is
 * stored here. Values are never saved without the user confirming them.
 */
import Anthropic from '@anthropic-ai/sdk';
import { timingSafeEqual } from 'node:crypto';
import { AI_LABEL_PROMPT, AI_LABEL_SCHEMA, type AiLabel, validateAiLabel } from '../../src/core/ocr/labelAi';

const DEFAULT_MODEL = 'claude-opus-5-5';
const GEMINI_BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';

class ScanError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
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
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  const accessCode = process.env.KES_ACCESS_CODE;
  const provider = anthropicKey ? 'anthropic' : geminiKey ? 'gemini' : null;
  const enabled = !!provider && !!accessCode;

  if (req.method === 'GET') return json(200, { enabled, provider: enabled ? provider : null });
  if (req.method !== 'POST') return json(405, { error: 'Metoda niedozwolona' });
  if (!enabled) return json(503, { error: 'Odczyt AI nie jest skonfigurowany na serwerze (brak klucza API lub KES_ACCESS_CODE).' });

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

  try {
    const label = provider === 'anthropic'
      ? await readWithClaude(anthropicKey!, body.image, mediaType)
      : await readWithGemini(geminiKey!, body.image, mediaType);
    return json(200, { label });
  } catch (e) {
    if (e instanceof ScanError) return json(e.status, { error: e.message });
    if (e instanceof SyntaxError) return json(502, { error: 'Nieczytelna odpowiedź modelu.' });
    return json(500, { error: e instanceof Error ? e.message : 'Nieznany błąd' });
  }
};

async function readWithClaude(apiKey: string, image: string, mediaType: string): Promise<AiLabel> {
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
            { type: 'image', source: { type: 'base64', media_type: mediaType as 'image/jpeg', data: image } },
            { type: 'text', text: AI_LABEL_PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') throw new ScanError(422, 'Model odmówił odczytu tego zdjęcia.');
    if (response.stop_reason === 'max_tokens') throw new ScanError(502, 'Odpowiedź modelu została ucięta.');
    const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return validateAiLabel(JSON.parse(text));
  } catch (e) {
    if (e instanceof ScanError || e instanceof SyntaxError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new ScanError(502, 'Klucz ANTHROPIC_API_KEY jest nieprawidłowy.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new ScanError(502, 'Klucz API nie ma dostępu do modelu albo brak środków na koncie Anthropic.');
    if (e instanceof Anthropic.RateLimitError) throw new ScanError(429, 'Za dużo zapytań — spróbuj za chwilę.');
    if (e instanceof Anthropic.BadRequestError) throw new ScanError(502, `Błąd zapytania do modelu: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new ScanError(504, 'Model nie odpowiedział na czas.');
    if (e instanceof Anthropic.APIError) throw new ScanError(502, `Błąd API (${e.status ?? '?'})`);
    throw e;
  }
}

// ---------------------------------------------------------------- Gemini ----

/** Our JSON schema → the OpenAPI subset Gemini's responseSchema accepts. */
function toGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (!node || typeof node !== 'object') return node;
  const o = node as Record<string, unknown>;
  if (Array.isArray(o.anyOf)) {
    const nonNull = (o.anyOf as Record<string, unknown>[]).find((x) => x.type !== 'null');
    return { ...(toGeminiSchema(nonNull) as object), nullable: true };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === 'additionalProperties') continue;
    out[k] = k === 'properties' ? Object.fromEntries(Object.entries(v as object).map(([pk, pv]) => [pk, toGeminiSchema(pv)])) : toGeminiSchema(v);
  }
  return out;
}

let geminiModel: Promise<string> | null = null;

/** GEMINI_MODEL, or the newest stable "flash" model the key can use. */
function pickGeminiModel(apiKey: string): Promise<string> {
  if (process.env.GEMINI_MODEL) return Promise.resolve(process.env.GEMINI_MODEL.replace(/^models\//, ''));
  if (!geminiModel) {
    geminiModel = (async () => {
      const res = await fetch(`${GEMINI_BASE}/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } });
      if (res.status === 400 || res.status === 401 || res.status === 403) throw new ScanError(502, 'Klucz GEMINI_API_KEY jest nieprawidłowy.');
      if (!res.ok) throw new ScanError(502, `Gemini: nie udało się pobrać listy modeli (${res.status})`);
      const { models = [] } = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
      const version = (n: string) => Number(/gemini-(\d+(?:\.\d+)?)/.exec(n)?.[1] ?? 0);
      const usable = models
        .map((m) => ({ id: m.name.replace(/^models\//, ''), methods: m.supportedGenerationMethods ?? [] }))
        .filter((m) => m.methods.includes('generateContent'))
        .sort((a, b) => version(b.id) - version(a.id) || a.id.length - b.id.length);
      // Prefer a stable "gemini-X-flash", then the alias, then any flash variant
      // that is not a lite / image / audio / live special-purpose model.
      const candidates = [
        ...usable.filter((m) => /^gemini-[\d.]+-flash(-\d{3})?$/.test(m.id)),
        ...usable.filter((m) => m.id === 'gemini-flash-latest'),
        ...usable.filter((m) => /^gemini-.*flash/.test(m.id) && !/lite|image|tts|audio|live|embed|thinking/.test(m.id)),
      ];
      if (!candidates.length) throw new ScanError(502, 'Gemini: brak dostępnego modelu „flash”. Ustaw GEMINI_MODEL.');
      return candidates[0].id;
    })().catch((e) => {
      geminiModel = null;
      throw e;
    });
  }
  return geminiModel;
}

async function readWithGemini(apiKey: string, image: string, mediaType: string): Promise<AiLabel> {
  const model = await pickGeminiModel(apiKey);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 50_000);
  let res: Response;
  try {
    res = await fetch(`${GEMINI_BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mediaType, data: image } }, { text: AI_LABEL_PROMPT }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: toGeminiSchema(AI_LABEL_SCHEMA) },
      }),
      signal: ctrl.signal,
    });
  } catch {
    throw new ScanError(504, ctrl.signal.aborted ? 'Model nie odpowiedział na czas.' : 'Brak połączenia z Gemini.');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) throw new ScanError(429, 'Wyczerpany darmowy limit Gemini — spróbuj za chwilę lub jutro.');
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? '';
    throw new ScanError(502, /api key/i.test(detail) ? 'Klucz GEMINI_API_KEY jest nieprawidłowy.' : `Gemini: ${detail || res.status}`);
  }
  if (!res.ok) throw new ScanError(502, `Gemini: błąd ${res.status}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
  const cand = data.candidates?.[0];
  if (!cand) throw new ScanError(422, 'Gemini odmówił odczytu tego zdjęcia.');
  if (cand.finishReason === 'MAX_TOKENS') throw new ScanError(502, 'Odpowiedź modelu została ucięta.');
  const text = (cand.content?.parts ?? []).map((p) => p.text ?? '').join('');
  return validateAiLabel(JSON.parse(text));
}
