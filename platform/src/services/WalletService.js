// ============================================================
// عندك — Andek · Wallet, cashback, coupons, loyalty (client
// mirror of the SQL ledger rules — server functions are the
// authority; these compute previews and validate locally).
// Rules (locked with the product owner):
//  - Cashback 2% credited ONLY on delivery, once (idempotent).
//  - Loyalty: 1 pt per 100 DZD subtotal; 100 pts = 50 DZD,
//    discount only in multiples of 50 DZD, capped by subtotal.
//  - Cancellation before pickup: full wallet refund.
// ============================================================
export const CASHBACK_RATE = 0.02;
export const POINTS_PER_100_DZD = 1;
export const POINTS_BLOCK = 100;        // 100 نقطة
export const POINTS_BLOCK_VALUE = 50;   // = 50 دج

export const cashbackFor = (subtotal) => Math.floor(Math.max(0, subtotal) * CASHBACK_RATE);
export const pointsEarnedFor = (subtotal) => Math.max(0, Math.floor(subtotal / 100)) * POINTS_PER_100_DZD;

/** Max redeemable discount for a points balance + subtotal. */
export function pointsDiscount(points, subtotal) {
  const blocks = Math.floor(Math.max(0, points) / POINTS_BLOCK);
  const value = Math.min(blocks * POINTS_BLOCK_VALUE, Math.floor(subtotal / POINTS_BLOCK_VALUE) * POINTS_BLOCK_VALUE);
  return { discount_dzd: value, points_used: (value / POINTS_BLOCK_VALUE) * POINTS_BLOCK };
}

/** Coupon evaluation with conditions (min subtotal, expiry, per-user). */
export function evaluateCoupon(coupon, { subtotal, deliveryFee, alreadyUsedByUser = 0, now = new Date() }) {
  if (!coupon || !coupon.is_active) return { ok: false, error: "coupon_inactive" };
  if (coupon.starts_at && now < new Date(coupon.starts_at)) return { ok: false, error: "coupon_not_started" };
  if (coupon.ends_at && now > new Date(coupon.ends_at)) return { ok: false, error: "coupon_expired" };
  if (subtotal < (coupon.min_subtotal_dzd || 0)) return { ok: false, error: "coupon_min_not_met" };
  if (coupon.per_user_limit != null && alreadyUsedByUser >= coupon.per_user_limit)
    return { ok: false, error: "coupon_user_limit" };
  if (coupon.kind === "percent")
    return { ok: true, discount_dzd: Math.floor(subtotal * coupon.value / 100), free_delivery: false };
  if (coupon.kind === "fixed")
    return { ok: true, discount_dzd: Math.min(coupon.value, subtotal), free_delivery: false };
  if (coupon.kind === "free_delivery")
    return { ok: true, discount_dzd: 0, free_delivery: true, saved_dzd: deliveryFee };
  return { ok: false, error: "coupon_kind_unknown" };
}

/** Delivery fee tiers (mirror of SQL delivery_fee()). */
export function deliveryFee(distanceM, fulfilment) {
  if (fulfilment === "pickup") return 0;
  if (distanceM <= 2000) return 100;
  if (distanceM <= 5000) return 200;
  return 300;
}

/** Full order totals — single source of truth for previews. */
export function computeTotals({ items, distanceM = 0, fulfilment = "home", coupon = null, points = 0, couponUsedByUser = 0 }) {
  const subtotal = items.reduce((s, it) => s + it.price_dzd * it.qty, 0);
  let fee = deliveryFee(distanceM, fulfilment);
  let discount = 0;
  if (coupon) {
    const r = evaluateCoupon(coupon, { subtotal, deliveryFee: fee, alreadyUsedByUser: couponUsedByUser });
    if (r.ok) { discount += r.discount_dzd || 0; if (r.free_delivery) fee = 0; }
  }
  const pts = pointsDiscount(points, Math.max(0, subtotal - discount));
  discount += pts.discount_dzd;
  return {
    subtotal_dzd: subtotal, delivery_fee_dzd: fee, discount_dzd: discount,
    points_used: pts.points_used, total_dzd: Math.max(0, subtotal + fee - discount),
    cashback_preview_dzd: cashbackFor(subtotal), points_preview: pointsEarnedFor(subtotal),
  };
}
