// ============================================================
// عندك — Andek · Smart Dispatch Engine
// Flow: store confirms stock FIRST → then nearest-courier
// matching over graduated radii, each offer with an accept
// deadline; on decline/timeout the next courier is offered.
// Mirrors SQL: dispatch_candidates() + dispatch_offers table.
// ============================================================
export const DISPATCH_RADII_M = [1500, 3000, 5000, 8000, 12000];
export const OFFER_TIMEOUT_MS = 45_000;

export function haversineM(a, b) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/**
 * Pure matching core (unit-tested): given couriers with live
 * positions, return offer plan grouped by graduated radius.
 */
export function planOffers(storeLoc, couriers, alreadyOffered = new Set()) {
  const withDist = couriers
    .filter((c) => c.is_available && c.loc && !alreadyOffered.has(c.id))
    .map((c) => ({ courier: c, distance_m: haversineM(storeLoc, c.loc) }))
    .sort((x, y) => x.distance_m - y.distance_m);
  const plan = [];
  for (const radius of DISPATCH_RADII_M) {
    const inRadius = withDist.filter((x) => x.distance_m <= radius && !plan.some((p) => p.courier.id === x.courier.id));
    for (const x of inRadius) plan.push({ ...x, radius_m: radius });
    if (plan.length) break;   // أول نطاق فيه مرشحون يكفي للجولة الأولى
  }
  return plan;
}

export class DispatchEngine {
  constructor(data, { now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    this.data = data; this.now = now; this.timers = new Map();
    this.setTimer = setTimer; this.clearTimer = clearTimer;
  }
  /** Start matching for a confirmed order. */
  async start(order) {
    await this.data.update("orders", order.id, { status: "courier_searching" });
    return this._offerRound(order);
  }
  async _offerRound(order) {
    const candidates = this.data.mode === "cloud"
      ? await this._cloudCandidates(order)
      : await this._localCandidates(order);
    if (!candidates.length) {
      await this.data.update("orders", order.id, { status: "failed" });
      return { matched: false, reason: "no_courier_available" };
    }
    const next = candidates[0];
    const offer = await this.data.insert("dispatch_offers", {
      order_id: order.id, courier_id: next.courier_id ?? next.courier.id,
      radius_m: next.radius_m, distance_m: next.distance_m,
      status: "offered", offered_at: new Date(this.now()).toISOString(),
      expires_at: new Date(this.now() + OFFER_TIMEOUT_MS).toISOString(),
    });
    const timer = this.setTimer(() => this._expire(order, offer.id), OFFER_TIMEOUT_MS);
    this.timers.set(offer.id, timer);
    return { matched: false, pending: true, offer };
  }
  async _cloudCandidates(order) {
    const offered = new Set((await this.data.list("dispatch_offers", (d) => d.order_id === order.id)).map((d) => d.courier_id));
    for (const radius of DISPATCH_RADII_M) {
      const rows = await this.data.rpc("dispatch_candidates", { p_order: order.id, p_radius_m: radius });
      const fresh = (rows || []).filter((r) => !offered.has(r.courier_id)).map((r) => ({ ...r, radius_m: radius }));
      if (fresh.length) return fresh;
    }
    return [];
  }
  async _localCandidates(order) {
    const store = await this.data.get("stores", order.store_id);
    const offered = new Set((await this.data.list("dispatch_offers", (d) => d.order_id === order.id)).map((d) => d.courier_id));
    const couriers = await this.data.list("courier_profiles", (c) => c.is_available);
    const profiles = await this.data.list("profiles", (p) => p.role === "courier");
    const merged = couriers.map((c) => ({ ...c, id: c.user_id, loc: c.current_loc_lat != null ? { lat: c.current_loc_lat, lng: c.current_loc_lng } : null }));
    void profiles;
    return planOffers({ lat: store.lat, lng: store.lng }, merged, offered);
  }
  async respond(offerId, courierId, accept) {
    const offer = await this.data.get("dispatch_offers", offerId);
    if (!offer || offer.courier_id !== courierId || offer.status !== "offered")
      throw new Error("offer_not_actionable");
    if (this.timers.has(offerId)) { this.clearTimer(this.timers.get(offerId)); this.timers.delete(offerId); }
    await this.data.update("dispatch_offers", offerId, {
      status: accept ? "accepted" : "declined", responded_at: new Date(this.now()).toISOString(),
    });
    const order = await this.data.get("orders", offer.order_id);
    if (accept) {
      await this.data.update("orders", order.id, { status: "courier_assigned", courier_id: courierId });
      return { assigned: true, order_id: order.id };
    }
    return this._offerRound(order);   // إعادة توجيه فورية للتالي
  }
  async _expire(order, offerId) {
    const offer = await this.data.get("dispatch_offers", offerId);
    if (offer && offer.status === "offered") {
      await this.data.update("dispatch_offers", offerId, { status: "expired" });
      return this._offerRound(order);
    }
  }
  /** ETA minutes: prep + ride at ~22 km/h urban average. */
  static etaMinutes(distanceM, prepMin = 10) {
    return Math.max(5, Math.round(prepMin + (distanceM / 1000 / 22) * 60));
  }
}
