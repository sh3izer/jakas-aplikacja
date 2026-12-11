/**
 * Tiny global store (no extra dependency): selected day + a data version
 * counter bumped after every write so all screens refresh instantly.
 */
import { useSyncExternalStore } from 'react';
import { todayKey } from '../core/dates';

type Listener = () => void;

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    set: (next: T) => {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (l: Listener) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

const dayStore = createStore<string>(todayKey());
const versionStore = createStore<number>(0);

export const selectDay = (day: string) => dayStore.set(day);
export const getSelectedDay = () => dayStore.get();
export const useSelectedDay = () => useSyncExternalStore(dayStore.subscribe, dayStore.get, dayStore.get);

/** Call after any database write. */
export const notifyDataChanged = () => versionStore.set(versionStore.get() + 1);
export const useDataVersion = () => useSyncExternalStore(versionStore.subscribe, versionStore.get, versionStore.get);
