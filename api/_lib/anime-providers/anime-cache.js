export class AnimeCache {
  constructor({ maxEntries = 500 } = {}) {
    this.maxEntries = maxEntries;
    this.entries = new Map();
    this.inFlight = new Map();
  }

  get(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      if (entry.staleUntil <= now) this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  getStale(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry || entry.staleUntil <= now) return null;
    return entry.value;
  }

  set(key, value, ttlMs, staleTtlMs = 24 * 60 * 60 * 1000, now = Date.now()) {
    if (!key || value === undefined) return;
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, {
      value,
      expiresAt: now + Math.max(0, ttlMs),
      staleUntil: now + Math.max(0, ttlMs) + Math.max(0, staleTtlMs),
    });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value);
    }
  }

  clear() {
    this.entries.clear();
    this.inFlight.clear();
  }

  getOrLoad(key, loader, ttlMs, staleTtlMs) {
    const cached = this.get(key);
    if (cached !== null) return Promise.resolve({ value: cached, cached: true, stale: false });
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const request = Promise.resolve().then(loader).then(value => {
      this.set(key, value, ttlMs, staleTtlMs);
      return { value, cached: false, stale: false };
    }).catch(error => {
      const stale = this.getStale(key);
      if (stale !== null) return { value: stale, cached: true, stale: true };
      throw error;
    }).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, request);
    return request;
  }
}
