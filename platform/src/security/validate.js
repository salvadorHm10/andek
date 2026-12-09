// ============================================================
// عندك — Andek · Validation & Sanitization (client mirror of
// server rules — the SERVER remains the authority; RLS + CHECK
// constraints in SQL enforce everything again.)
// ============================================================

/** Escape any string before injecting into HTML (XSS defence). */
export function esc(s) {
  return String(s ?? "").replace(/[&<>"'`]/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
    "'": "&#39;", "`": "&#96;",
  }[c]));
}

/** Strip control chars + collapse whitespace; hard length cap. */
export function cleanText(s, max = 300) {
  return String(s ?? "").replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * Algerian mobile: 05/06/07 + 8 digits, or +213 / 00213 forms.
 * Returns normalized 10-digit local form or null.
 */
export function normalizeDZPhone(raw) {
  let d = String(raw ?? "").replace(/[\s\-().]/g, "");
  if (d.startsWith("+213")) d = "0" + d.slice(4);
  else if (d.startsWith("00213")) d = "0" + d.slice(5);
  else if (d.startsWith("213") && d.length === 12) d = "0" + d.slice(3);
  return /^0[567]\d{8}$/.test(d) ? d : null;
}
export const isValidDZPhone = (raw) => normalizeDZPhone(raw) !== null;

/** Privacy mask shown after delivery: 0551••••67 */
export function maskPhone(p) {
  const d = normalizeDZPhone(p);
  return d ? d.slice(0, 4) + "••••" + d.slice(8) : "";
}

const ok = (value) => ({ ok: true, value });
const err = (error) => ({ ok: false, error });

export function validatePersonName(v) {
  const s = cleanText(v, 80);
  return s.length >= 2 ? ok(s) : err("name_short");
}
export function validatePrice(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? ok(Math.round(n)) : err("price_invalid");
}
export function validateQty(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? ok(n) : err("qty_invalid");
}
export function validateStars(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? ok(n) : err("stars_invalid");
}
export function validateComplaintBody(v) {
  const s = cleanText(v, 3000);
  return s.length >= 10 ? ok(s) : err("complaint_short");
}
export function validateMessageBody(v) {
  const s = cleanText(v, 2000);
  return s.length >= 1 ? ok(s) : err("message_empty");
}
export function validateCouponCode(v) {
  const s = String(v ?? "").toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 24);
  return s.length >= 3 ? ok(s) : err("coupon_invalid");
}

/** Validate a full checkout payload before it ever leaves the device. */
export function validateCheckout(p) {
  const name = validatePersonName(p?.buyer_name);
  if (!name.ok) return name;
  const phone = normalizeDZPhone(p?.buyer_phone);
  if (!phone) return err("phone_invalid");
  if (!Array.isArray(p?.items) || p.items.length === 0) return err("cart_empty");
  for (const it of p.items) {
    const q = validateQty(it?.qty);
    if (!q.ok) return q;
    if (typeof it?.product_id !== "string" || it.product_id.length < 8) return err("product_invalid");
  }
  if (p?.is_gift && p?.gift_recipient?.phone && !normalizeDZPhone(p.gift_recipient.phone))
    return err("gift_phone_invalid");
  return ok({ ...p, buyer_name: name.value, buyer_phone: phone });
}

/** Reject obviously hostile payloads (prototype pollution / oversized). */
export function assertSafePayload(obj, maxKeys = 64) {
  if (!obj || typeof obj !== "object") throw new Error("payload_invalid");
  const keys = Object.keys(obj);
  if (keys.length > maxKeys) throw new Error("payload_too_large");
  for (const k of keys) {
    if (k === "__proto__" || k === "constructor" || k === "prototype")
      throw new Error("payload_forbidden_key");
  }
  return obj;
}
