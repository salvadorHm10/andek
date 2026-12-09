import { test } from "node:test";
import assert from "node:assert/strict";
import { planOffers, haversineM } from "../src/services/DispatchEngine.js";
import { computeTotals, pointsDiscount, evaluateCoupon, cashbackFor } from "../src/services/WalletService.js";
import { normalizeDZPhone, maskPhone, validateCheckout, esc } from "../src/security/validate.js";
import { searchCatalog } from "../src/services/SearchEngine.js";

test("haversine: Algiers centre sanity", () => {
  const d = haversineM({ lat: 36.75, lng: 3.06 }, { lat: 36.76, lng: 3.06 });
  assert.ok(d > 1000 && d < 1250, "≈1.1km north, got " + d);
});
test("dispatch: nearest first, graduated radius, excludes offered/unavailable", () => {
  const store = { lat: 36.75, lng: 3.06 };
  const couriers = [
    { id: "far", is_available: true, loc: { lat: 36.85, lng: 3.06 } },
    { id: "near", is_available: true, loc: { lat: 36.751, lng: 3.06 } },
    { id: "off", is_available: false, loc: { lat: 36.7505, lng: 3.06 } },
    { id: "tried", is_available: true, loc: { lat: 36.7502, lng: 3.06 } },
  ];
  const plan = planOffers(store, couriers, new Set(["tried"]));
  assert.equal(plan[0].courier.id, "near");
  assert.ok(plan.every((p) => p.courier.id !== "off" && p.courier.id !== "tried"));
  assert.equal(plan[0].radius_m, 1500);
});
test("wallet: totals with ANDEK10 + free-delivery logic + points blocks", () => {
  const t = computeTotals({
    items: [{ price_dzd: 1000, qty: 2 }], distanceM: 1500,
    coupon: { code: "ANDEK10", kind: "percent", value: 10, min_subtotal_dzd: 500, is_active: true, per_user_limit: 1 },
    points: 250,
  });
  assert.equal(t.subtotal_dzd, 2000);
  assert.equal(t.delivery_fee_dzd, 100);
  assert.equal(t.discount_dzd, 200 + 100); // 10% + نقطتان × 50 (250 نقطة = كتلتان... تُحسب بعد الخصم)
  assert.equal(t.total_dzd, 2000 + 100 - t.discount_dzd);
  assert.equal(t.cashback_preview_dzd, 40);
});
test("points: multiples of 50 only, capped by subtotal", () => {
  assert.deepEqual(pointsDiscount(199, 1000), { discount_dzd: 50, points_used: 100 });
  assert.deepEqual(pointsDiscount(1000, 120), { discount_dzd: 100, points_used: 200 });
  assert.deepEqual(pointsDiscount(0, 500), { discount_dzd: 0, points_used: 0 });
});
test("coupon: expiry and min-subtotal enforced", () => {
  const c = { kind: "percent", value: 10, min_subtotal_dzd: 500, is_active: true, ends_at: "2020-01-01" };
  assert.equal(evaluateCoupon(c, { subtotal: 1000, deliveryFee: 100 }).error, "coupon_expired");
  const c2 = { kind: "percent", value: 10, min_subtotal_dzd: 500, is_active: true };
  assert.equal(evaluateCoupon(c2, { subtotal: 100, deliveryFee: 100 }).error, "coupon_min_not_met");
});
test("phone: DZ normalization + masking", () => {
  assert.equal(normalizeDZPhone("+213 551 23 45 67"), "0551234567");
  assert.equal(normalizeDZPhone("00213661234567"), "0661234567");
  assert.equal(normalizeDZPhone("021234567"), null);
  assert.equal(maskPhone("0551234567"), "0551••••67");
});
test("checkout validation rejects bad phone & empty cart", () => {
  assert.equal(validateCheckout({ buyer_name: "أحمد", buyer_phone: "123", items: [{ product_id: "12345678", qty: 1 }] }).error, "phone_invalid");
  assert.equal(validateCheckout({ buyer_name: "أحمد", buyer_phone: "0551234567", items: [] }).error, "cart_empty");
  assert.ok(validateCheckout({ buyer_name: "أحمد", buyer_phone: "0551234567", items: [{ product_id: "12345678", qty: 2 }] }).ok);
});
test("xss escape", () => {
  assert.equal(esc('<img onerror="x">'), "&lt;img onerror=&quot;x&quot;&gt;");
});
test("search: arabic normalization + facets", () => {
  const items = [
    { id: "1", name: "حليب كانديا", category_id: "grocery", stock_status: "in_stock", price_dzd: 130, loc: { lat: 36.751, lng: 3.06 } },
    { id: "2", name: "حليب بودرة", category_id: "grocery", stock_status: "out_of_stock", price_dzd: 900, loc: { lat: 36.751, lng: 3.06 } },
  ];
  const r = searchCatalog(items, { query: "حليب", inStockOnly: true }, { origin: { lat: 36.75, lng: 3.06 } });
  assert.equal(r.length, 1); assert.equal(r[0].id, "1");
});
