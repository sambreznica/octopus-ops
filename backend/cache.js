const TTL = 5 * 60 * 1000;

const store = new Map();

export function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > TTL) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

export function set(key, value) {
  store.set(key, { value, ts: Date.now() });
}

export function clear() {
  store.clear();
}

export function lastFetchTime() {
  let latest = null;
  for (const entry of store.values()) {
    if (!latest || entry.ts > latest) latest = entry.ts;
  }
  return latest ? new Date(latest).toISOString() : null;
}
