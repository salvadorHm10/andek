// ============================================================
// عندك — Andek · Search & filtering engine (instant, local;
// mirrors the server-side tsvector/trigram search contract).
// ============================================================
import { haversineM } from "./DispatchEngine.js";

const norm = (s) => String(s ?? "").toLowerCase()
  .replace(/[ً-ٰٟ]/g, "").replace(/[إأآ]/g, "ا")
  .replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

export function matchesQuery(item, q) {
  if (!q) return true;
  const hay = norm([item.name, item.store_name, item.category_id, item.description].filter(Boolean).join(" "));
  return norm(q).split(/\s+/).every((w) => hay.includes(w));
}

/**
 * Filter + sort products/stores with all marketplace facets:
 * query, category, max distance, min rating, open-now, in-stock
 * only, offers only, favorites only. Sort: nearest | rating |
 * price_asc | price_desc | freshest.
 */
export function searchCatalog(items, criteria, ctx) {
  const { query = "", category = null, maxKm = null, minRating = 0,
          openNowOnly = false, inStockOnly = false, offersOnly = false,
          favoritesOnly = false, sort = "nearest" } = criteria || {};
  const favs = ctx?.favorites || new Set();
  const out = items.filter((it) => {
    if (!matchesQuery(it, query)) return false;
    if (category && it.category_id !== category) return false;
    if (inStockOnly && it.stock_status === "out_of_stock") return false;
    if (offersOnly && !(it.old_price_dzd > it.price_dzd)) return false;
    if (favoritesOnly && !favs.has(it.id)) return false;
    if (minRating && (it.rating_avg || 0) < minRating) return false;
    if (openNowOnly && it.is_open === false) return false;
    if (maxKm != null && ctx?.origin && it.loc) {
      it._dist = haversineM(ctx.origin, it.loc);
      if (it._dist > maxKm * 1000) return false;
    } else if (ctx?.origin && it.loc) it._dist = haversineM(ctx.origin, it.loc);
    return true;
  });
  const by = {
    nearest: (a, b) => (a._dist ?? 1e12) - (b._dist ?? 1e12),
    rating: (a, b) => (b.rating_avg || 0) - (a.rating_avg || 0),
    price_asc: (a, b) => (a.price_dzd ?? 0) - (b.price_dzd ?? 0),
    price_desc: (a, b) => (b.price_dzd ?? 0) - (a.price_dzd ?? 0),
    freshest: (a, b) => new Date(b.stock_fresh_at || 0) - new Date(a.stock_fresh_at || 0),
  };
  return out.sort(by[sort] || by.nearest);
}
