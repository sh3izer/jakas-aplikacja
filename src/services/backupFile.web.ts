import { BASE_PATH } from './webBase';

/**
 * PWA backup: on iOS the share sheet lets the user save the file to Files /
 * iCloud Drive; elsewhere the file is downloaded.
 */
export const backupSupported = true;

export async function saveBackupFile(json: string, name: string): Promise<void> {
  const file = new File([json], name, { type: 'application/json' });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Kopia zapasowa Kęs' });
      return;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function pickBackupFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? await f.text() : null);
    };
    input.click();
  });
}

/** Restarts the app on the home screen so every screen reads the restored data. */
export function reloadApp() {
  window.location.replace(`${BASE_PATH}/`);
}
