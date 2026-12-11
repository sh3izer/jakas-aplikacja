/** Native: file backup UI not wired yet (data lives in the app sandbox / iCloud device backup). */
export const backupSupported = false;
export async function saveBackupFile(_json: string, _name: string): Promise<void> {
  throw new Error('Niedostępne w tej wersji');
}
export async function pickBackupFile(): Promise<string | null> {
  return null;
}
export function reloadApp() {}
