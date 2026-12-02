const memoryStore = new Map();

/**
 * Safely read a JSON value from localStorage with an in-memory fallback.
 */
export function readLocal(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw === null || raw === undefined) {
      return memoryStore.has(key) ? memoryStore.get(key) : fallback;
    }
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return memoryStore.has(key) ? memoryStore.get(key) : fallback;
  }
}

/**
 * Safely write a JSON value to localStorage and keep the in-memory copy updated.
 */
export function writeLocal(key, value) {
  memoryStore.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or restricted storage errors; memoryStore remains active.
  }
}

/**
 * Generate the next numeric ID for auto-incrementing local collections.
 */
export function nextNumericId(rows) {
  const maxId = (Array.isArray(rows) ? rows : []).reduce((max, row) => {
    const n = Number(row?.id);
    return Number.isInteger(n) && n > max ? n : max;
  }, 0);
  return maxId + 1;
}

/**
 * Upsert one or more records by `id` into an array stored at `key`.
 */
export function upsertById(key, incoming) {
  const current = readLocal(key, []);
  const items = Array.isArray(incoming) ? incoming : [incoming];
  const next = [...(Array.isArray(current) ? current : [])];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const id = item.id !== undefined && item.id !== null && item.id !== ''
      ? item.id
      : nextNumericId(next);
    const record = { ...item, id };
    const idx = next.findIndex((existing) => existing?.id === id);
    if (idx >= 0) {
      next[idx] = { ...next[idx], ...record };
    } else {
      next.push(record);
    }
  }

  writeLocal(key, next);
  return next;
}
