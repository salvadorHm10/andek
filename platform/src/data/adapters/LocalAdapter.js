// ============================================================
// عندك — Andek · LocalAdapter — Offline-First storage.
// IndexedDB primary, localStorage fallback. Same repository
// interface as SupabaseAdapter so the UI never knows the diff.
// ============================================================
const DB_NAME = "andek_db_v1";
const LS_PREFIX = "andek_idb_fallback:";

function idbAvailable() {
  try { return typeof indexedDB !== "undefined"; } catch { return false; }
}
function openDb(stores) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of stores) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function idbTx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const os = tx.objectStore(store);
    const out = fn(os);
    tx.oncomplete = () => resolve(out?._v);
    tx.onerror = () => reject(tx.error);
    if (out && typeof out === "object") out._req?.addEventListener?.("success", () => (out._v = out._req.result));
  });
}
const lsGet = (k, d) => { try { const v = localStorage.getItem(LS_PREFIX + k); return v ? JSON.parse(v) : d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(LS_PREFIX + k, JSON.stringify(v)); } catch {} };

export class LocalAdapter {
  constructor(collections) { this.collections = collections; this.db = null; }
  async init() {
    if (idbAvailable()) { try { this.db = await openDb(this.collections); } catch { this.db = null; } }
    return this;
  }
  async _all(coll) {
    if (this.db) {
      return new Promise((resolve, reject) => {
        const req = this.db.transaction(coll, "readonly").objectStore(coll).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }
    return lsGet(coll, []);
  }
  async _put(coll, row) {
    if (this.db) {
      return new Promise((resolve, reject) => {
        const req = this.db.transaction(coll, "readwrite").objectStore(coll).put(row);
        req.onsuccess = () => resolve(row);
        req.onerror = () => reject(req.error);
      });
    }
    const all = lsGet(coll, []);
    const i = all.findIndex((r) => r.id === row.id);
    if (i >= 0) all[i] = row; else all.push(row);
    lsSet(coll, all);
    return row;
  }
  async _del(coll, id) {
    if (this.db) {
      return new Promise((resolve, reject) => {
        const req = this.db.transaction(coll, "readwrite").objectStore(coll).delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    }
    lsSet(coll, lsGet(coll, []).filter((r) => r.id !== id));
    return true;
  }
  // ---- Repository interface ----
  async list(coll, filter = () => true) { return (await this._all(coll)).filter(filter); }
  async get(coll, id) { return (await this._all(coll)).find((r) => r.id === id) || null; }
  async insert(coll, row) { row.id = row.id || crypto.randomUUID(); return this._put(coll, row); }
  async update(coll, id, patch) {
    const cur = await this.get(coll, id);
    if (!cur) throw new Error("not_found:" + coll + "/" + id);
    return this._put(coll, { ...cur, ...patch, updated_at: new Date().toISOString() });
  }
  async remove(coll, id) { return this._del(coll, id); }
  /** Offline outbox: mutations queue here and sync when online. */
  async enqueue(op) {
    const q = lsGet("__outbox", []);
    q.push({ ...op, queued_at: Date.now() });
    lsSet("__outbox", q);
    return q.length;
  }
  async drainOutbox(handler) {
    const q = lsGet("__outbox", []);
    const left = [];
    for (const op of q) { try { await handler(op); } catch { left.push(op); } }
    lsSet("__outbox", left);
    return { synced: q.length - left.length, pending: left.length };
  }
  subscribe() { return () => {}; }  // المحلي: لا بث حي — الواجهة تعيد الرسم يدوياً
}
