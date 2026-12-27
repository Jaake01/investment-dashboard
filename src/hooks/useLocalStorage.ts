import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { loadFromStorage, saveToStorage } from '../lib/storage';

// `persist: false` keeps it in memory only, starting from `initial` — for the
// demo, which must neither read nor overwrite the visitor's own data.
export function useLocalStorage<T>(key: string, initial: T, persist = true): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (persist ? loadFromStorage(key, initial) : initial));

  useEffect(() => {
    if (persist) saveToStorage(key, value);
  }, [key, value, persist]);

  return [value, setValue];
}
