/**
 * Cache LRU limitado. Si un valor contiene expiresAt (epoch ms), se elimina al
 * vencer. Diseñado para URLs privadas firmadas: no extiende su vigencia y el
 * dueño puede limpiar toda la caché al cambiar de identidad.
 */
export class LruTtlCache {
  constructor({ maxEntries = 128, now = () => Date.now() } = {}) {
    this.maxEntries = Math.max(1, Math.floor(Number(maxEntries) || 128));
    this.now = now;
    this.entriesMap = new Map();
  }

  get size() { this.pruneExpired(); return this.entriesMap.size; }

  get(key) {
    const entry = this.entriesMap.get(key);
    if (entry === undefined) return undefined;
    if (Number.isFinite(entry?.expiresAt) && entry.expiresAt <= this.now()) {
      this.entriesMap.delete(key);
      return undefined;
    }
    this.entriesMap.delete(key);
    this.entriesMap.set(key, entry);
    return entry;
  }

  set(key, value) {
    this.pruneExpired();
    this.entriesMap.delete(key);
    this.entriesMap.set(key, value);
    while (this.entriesMap.size > this.maxEntries) {
      const oldest = this.entriesMap.keys().next().value;
      this.entriesMap.delete(oldest);
    }
    return this;
  }

  has(key) { return this.get(key) !== undefined; }
  delete(key) { return this.entriesMap.delete(key); }
  clear() { this.entriesMap.clear(); }
  keys() { this.pruneExpired(); return this.entriesMap.keys(); }
  values() { this.pruneExpired(); return this.entriesMap.values(); }
  entries() { this.pruneExpired(); return this.entriesMap.entries(); }
  [Symbol.iterator]() { return this.entries(); }

  pruneExpired() {
    const now = this.now();
    for (const [key, value] of this.entriesMap) {
      if (Number.isFinite(value?.expiresAt) && value.expiresAt <= now) this.entriesMap.delete(key);
    }
  }
}
