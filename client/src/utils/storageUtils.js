/**
 * Safe JSON persistence helpers over localStorage so storage quota or private
 * browsing errors never break UI rendering.
 */
export function readStorageJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeStorageJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / security errors in restricted contexts
  }
}
