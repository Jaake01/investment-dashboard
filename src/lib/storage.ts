const PREFIX = 'invdash';

export function storageKey(name: string, version = 1): string {
  return `${PREFIX}:${name}:v${version}`;
}

export function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const value = JSON.parse(raw) as T;
    // Something of the wrong shape would crash the app on every load.
    const isWrongShape = fallback !== null && (value === null || typeof value !== typeof fallback || Array.isArray(value) !== Array.isArray(fallback));
    return isWrongShape ? fallback : value;
  } catch {
    return fallback;
  }
}

export function saveToStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage unavailable (private mode / quota) - fail silently, in-memory state still works
  }
}

// Everything this app stored. Other apps on the same origin (every GitHub
// Pages site of one account shares it) are left alone.
export function clearStorage(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(`${PREFIX}:`)) window.localStorage.removeItem(key);
    }
  } catch {
    // see saveToStorage
  }
}
