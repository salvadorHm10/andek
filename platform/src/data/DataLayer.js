// ============================================================
// عندك — Andek · DataLayer (Repository / Adapter facade)
// The ONLY door the UI uses. Cloud when configured + online,
// local offline-first otherwise, with an outbox that syncs
// queued mutations when connectivity returns.
// ============================================================
import { SupabaseAdapter } from "./adapters/SupabaseAdapter.js";
import { LocalAdapter } from "./adapters/LocalAdapter.js";

export const COLLECTIONS = [
  "profiles", "addresses", "categories", "stores", "products", "orders",
  "order_items", "courier_profiles", "dispatch_offers", "wallet_accounts",
  "loyalty_accounts", "coupons", "reviews", "favorites", "conversations",
  "messages", "notifications", "complaints", "support_messages",
  "verification_documents",
];

export class DataLayer {
  constructor({ cloud = null, local }) {
    this.cloud = cloud;         // SupabaseAdapter | null
    this.local = local;         // LocalAdapter (always present)
    this.online = typeof navigator !== "undefined" ? navigator.onLine : true;
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => { this.online = true; this.flushOutbox(); });
      window.addEventListener("offline", () => { this.online = false; });
    }
  }
  static async boot({ supabase = null, url = "", anonKey = "", createClient = null } = {}) {
    const local = await new LocalAdapter(COLLECTIONS).init();
    let cloud = null;
    if (url && anonKey && createClient) {
      try { cloud = await SupabaseAdapter.create(createClient, url, anonKey); }
      catch { cloud = null; }   // فشل الاتصال لا يكسر التطبيق أبداً
    }
    return new DataLayer({ cloud, local });
  }
  get mode() { return this.cloud && this.online ? "cloud" : "local"; }
  _read() { return this.mode === "cloud" ? this.cloud : this.local; }
  async list(coll, filter) { return this._read().list(coll, filter); }
  async get(coll, id) { return this._read().get(coll, id); }
  async insert(coll, row) {
    if (this.mode === "cloud") return this.cloud.insert(coll, row);
    const saved = await this.local.insert(coll, row);
    if (this.cloud) await this.local.enqueue({ type: "insert", coll, row: saved });
    return saved;
  }
  async update(coll, id, patch) {
    if (this.mode === "cloud") return this.cloud.update(coll, id, patch);
    const saved = await this.local.update(coll, id, patch);
    if (this.cloud) await this.local.enqueue({ type: "update", coll, id, patch });
    return saved;
  }
  async remove(coll, id) {
    if (this.mode === "cloud") return this.cloud.remove(coll, id);
    const r = await this.local.remove(coll, id);
    if (this.cloud) await this.local.enqueue({ type: "remove", coll, id });
    return r;
  }
  async rpc(fn, args) {
    if (!this.cloud || !this.online) throw new Error("rpc_requires_cloud");
    return this.cloud.rpc(fn, args);
  }
  subscribe(coll, filter, onEvent) {
    if (this.cloud && this.online) return this.cloud.subscribe(coll, filter, onEvent);
    return () => {};
  }
  async flushOutbox() {
    if (!this.cloud || !this.online) return { synced: 0, pending: -1 };
    return this.local.drainOutbox(async (op) => {
      if (op.type === "insert") await this.cloud.insert(op.coll, op.row);
      else if (op.type === "update") await this.cloud.update(op.coll, op.id, op.patch);
      else if (op.type === "remove") await this.cloud.remove(op.coll, op.id);
    });
  }
}
