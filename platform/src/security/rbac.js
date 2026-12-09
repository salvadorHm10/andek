// ============================================================
// عندك — Andek · RBAC capability matrix (UI mirror only).
// Enforcement lives in PostgreSQL RLS (migration 0003) and the
// order state-machine trigger (migration 0002). This matrix only
// decides what the UI shows — never what the server allows.
// ============================================================
export const ROLES = ["buyer", "seller", "courier", "admin", "support"];

export const CAPABILITIES = {
  "order.create":        ["buyer"],
  "order.cancel.early":  ["buyer", "admin"],          // قبل استلام الموصّل فقط
  "order.confirm":       ["seller", "admin"],
  "order.prepare":       ["seller", "admin"],
  "dispatch.respond":    ["courier"],
  "order.pickup":        ["courier", "admin"],
  "order.deliver":       ["courier", "admin"],
  "product.manage":      ["seller", "admin"],
  "store.manage":        ["seller", "admin"],
  "stock.manage":        ["seller", "admin"],
  "wallet.view.own":     ["buyer", "seller", "courier"],
  "wallet.adjust":       ["admin"],                    // عبر wallet_apply + audit فقط
  "complaint.create":    ["buyer", "seller", "courier"],
  "complaint.moderate":  ["admin", "support"],
  "document.review":     ["admin", "support"],
  "support.inbox":       ["admin", "support"],
  "audit.view":          ["admin", "support"],
  "coupon.manage":       ["admin"],
  "user.moderate":       ["admin"],
};

export function can(role, capability) {
  return (CAPABILITIES[capability] || []).includes(role);
}
export function capabilitiesFor(role) {
  return Object.keys(CAPABILITIES).filter((c) => can(role, c));
}
