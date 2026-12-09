// ============================================================
// عندك — Andek · Realtime tracking: subscribes to order status
// + courier location streams; degrades to polling offline.
// Privacy: after 'delivered', exact addresses/phones are
// masked in every payload leaving this layer.
// ============================================================
import { maskPhone } from "../security/validate.js";

export const ORDER_FLOW = ["placed", "store_confirming", "confirmed", "preparing",
  "courier_searching", "courier_assigned", "picked_up", "on_the_way", "delivered"];

export function publicOrderView(order) {
  if (!order) return null;
  const done = order.status === "delivered" || order.status === "refunded";
  return {
    ref: order.ref, status: order.status,
    step: ORDER_FLOW.indexOf(order.status),
    total_dzd: order.total_dzd, fulfilment: order.fulfilment,
    buyer_phone: done ? maskPhone(order.buyer_phone) : order.buyer_phone,
    delivery_address: done ? null : order.delivery_address,   // إخفاء بعد التسليم
    courier_id: order.courier_id || null,
    updated_at: order.updated_at,
  };
}

export class TrackingService {
  constructor(data) { this.data = data; this.unsubs = []; }
  watchOrder(orderId, onUpdate) {
    const unsub = this.data.subscribe("orders", `id=eq.${orderId}`, (p) => {
      if (p.new) onUpdate({ type: "status", order: publicOrderView(p.new) });
    });
    const unsubLoc = this.data.subscribe("courier_locations", `order_id=eq.${orderId}`, (p) => {
      if (p.new) onUpdate({ type: "courier_location", at: p.new.created_at });
    });
    this.unsubs.push(unsub, unsubLoc);
    return () => { unsub(); unsubLoc(); };
  }
  close() { this.unsubs.forEach((u) => { try { u(); } catch {} }); this.unsubs = []; }
}
