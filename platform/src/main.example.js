// عندك — Andek · Bootstrap example: how the UI connects.
// Cloud when env is set, offline-first local otherwise.
import { createClient } from "@supabase/supabase-js";
import { DataLayer } from "./data/DataLayer.js";
import { DispatchEngine } from "./services/DispatchEngine.js";
import { TrackingService } from "./services/TrackingService.js";

import { SUPABASE_URL, SUPABASE_ANON_KEY, cloudConfigured } from "./config.js";

const url = SUPABASE_URL || import.meta.env?.VITE_SUPABASE_URL || "";
const anon = SUPABASE_ANON_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY || "";

export async function bootAndek() {
  const data = await DataLayer.boot({
    url, anonKey: anon, createClient: url && anon ? createClient : null,
  });
  const dispatch = new DispatchEngine(data);
  const tracking = new TrackingService(data);
  if ("serviceWorker" in navigator) {
    try { await navigator.serviceWorker.register("./sw.js"); } catch {}
  }
  return { data, dispatch, tracking, mode: data.mode };
}
