import type { AlertButton } from './actions';

export interface DialogSpec {
  title: string;
  message?: string;
  buttons: AlertButton[];
  sheet: boolean;
}

let current: DialogSpec | null = null;
const listeners = new Set<() => void>();
export const getDialog = () => current;
export const subscribeDialog = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export function openDialog(d: DialogSpec) {
  current = d;
  listeners.forEach((l) => l());
}
export function closeDialog() {
  current = null;
  listeners.forEach((l) => l());
}
