/**
 * Netlify Scheduled Function: every minute, sends the reminders that are due
 * (Web Push). Not reachable over HTTP.
 */
import { runCron } from '../lib/reminderServer';
import { netlifyDeps } from '../lib/netlifyDeps';

export default async (): Promise<void> => {
  const r = await runCron(netlifyDeps());
  if (r.sent || r.failed || r.removed) console.log('reminders', JSON.stringify(r));
};

export const config = { schedule: '* * * * *' };
