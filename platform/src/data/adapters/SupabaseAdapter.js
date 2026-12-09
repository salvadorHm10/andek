// ============================================================
// عندك — Andek · SupabaseAdapter — cloud repository.
// Requires @supabase/supabase-js and env keys (see .env.example).
// RLS in the database enforces every rule — this layer is thin.
// ============================================================
export class SupabaseAdapter {
  constructor(supabaseClient) { this.sb = supabaseClient; }
  static async create(createClient, url, anonKey) {
    const sb = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
      realtime: { params: { eventsPerSecond: 5 } },
    });
    return new SupabaseAdapter(sb);
  }
  async list(coll, filterFn) {
    let q = this.sb.from(coll).select("*");
    const { data, error } = await q;
    if (error) throw error;
    return filterFn ? data.filter(filterFn) : data;
  }
  async get(coll, id) {
    const { data, error } = await this.sb.from(coll).select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  }
  async insert(coll, row) {
    const { data, error } = await this.sb.from(coll).insert(row).select().single();
    if (error) throw error;
    return data;
  }
  async update(coll, id, patch) {
    const { data, error } = await this.sb.from(coll).update(patch).eq("id", id).select().single();
    if (error) throw error;
    return data;
  }
  async remove(coll, id) {
    const { error } = await this.sb.from(coll).delete().eq("id", id);
    if (error) throw error;
    return true;
  }
  /** Server-side functions (security definer in SQL). */
  async rpc(fn, args) {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw error;
    return data;
  }
  /** Realtime channel for live order tracking (postgres_changes + broadcast). */
  subscribe(coll, filter, onEvent) {
    const ch = this.sb.channel("rt:" + coll + ":" + (filter || "all"))
      .on("postgres_changes",
        { event: "*", schema: "public", table: coll, ...(filter ? { filter } : {}) },
        (payload) => onEvent(payload))
      .subscribe();
    return () => this.sb.removeChannel(ch);
  }
  channel(name) { return this.sb.channel(name); }
}
