// ============================================================
// عندك — Andek · CacheManager: 3-tier caching
//  L1 memory (hot) · L2 Cache Storage via Service Worker
//  (static + catalog snapshots) · L3 IndexedDB (offline data)
// ============================================================
const mem = new Map();
export const MemCache = {
  get(k) { const e = mem.get(k); if (!e) return null; if (Date.now() > e.exp) { mem.delete(k); return null; } return e.v; },
  set(k, v, ttlMs = 60_000) { mem.set(k, { v, exp: Date.now() + ttlMs }); },
  invalidate(prefix = "") { for (const k of [...mem.keys()]) if (k.startsWith(prefix)) mem.delete(k); },
};

/** Stale-while-revalidate for catalog reads. */
export async function swr(key, fetcher, { ttlMs = 60_000 } = {}) {
  const hit = MemCache.get(key);
  if (hit) return hit;
  const v = await fetcher();
  MemCache.set(key, v, ttlMs);
  return v;
}

/** Ask the Service Worker to precache a URL list (catalog media). */
export function precacheUrls(urls) {
  if (navigator.serviceWorker?.controller)
    navigator.serviceWorker.controller.postMessage({ type: "PRECACHE", urls });
}
