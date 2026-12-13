/**
 * Push notifications for reminders are delivered through the PWA's server
 * (Web Push) — see push.web.ts. Native builds would use expo-notifications;
 * not wired up yet.
 */
import type { ReminderState } from '../core/reminders';

export type PushAvailability = 'ok' | 'install' | 'unsupported' | 'denied';

export const pushAvailability = (): PushAvailability => 'unsupported';
export async function pushServerEnabled(): Promise<boolean> {
  return false;
}
export async function hasPushSubscription(): Promise<boolean> {
  return false;
}
export async function enablePush(_code: string, _deviceId: string, _getState: () => Promise<ReminderState>): Promise<void> {
  throw new Error('Powiadomienia działają tylko w wersji PWA.');
}
export async function syncPush(_code: string, _deviceId: string, _state: ReminderState): Promise<'ok' | 'unregistered'> {
  return 'unregistered';
}
export async function testPush(_code: string, _deviceId: string): Promise<void> {
  throw new Error('Powiadomienia działają tylko w wersji PWA.');
}
export async function disablePush(_code: string, _deviceId: string): Promise<void> {}
