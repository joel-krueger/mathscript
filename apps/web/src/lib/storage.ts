// localStorage can be missing or throw (private mode, blocked site data). These helpers never
// throw; callers treat stored values as a convenience only.

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not available: the value just won't be remembered.
  }
}
