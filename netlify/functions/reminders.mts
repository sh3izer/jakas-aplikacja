/**
 * Netlify Function: the app syncs its reminders here (see
 * netlify/lib/reminderServer.ts for the API). Protected by KES_ACCESS_CODE —
 * the same code as AI scanning. No other configuration is needed: push keys
 * (VAPID) are generated on first use and kept in Netlify Blobs.
 */
import { handleApi } from '../lib/reminderServer';
import { netlifyDeps } from '../lib/netlifyDeps';

export default async (req: Request): Promise<Response> => {
  try {
    return await handleApi(req, netlifyDeps());
  } catch (e) {
    console.error('reminders', e);
    return new Response(JSON.stringify({ error: 'Błąd serwera przypomnień' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
};
