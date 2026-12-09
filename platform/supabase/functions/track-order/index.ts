// عندك — Andek · Edge Function: track-order (public, privacy-safe)
// التتبع العمومي: رقم الطلب + هاتف المشتري. الهاتف الخاطئ لا
// يكشف شيئاً. بعد التسليم تُخفى البيانات الدقيقة تلقائياً.
import { createClient } from "jsr:@supabase/supabase-js@2";

const normPhone = (raw: string) => {
  let d = String(raw || "").replace(/[\s\-().]/g, "");
  if (d.startsWith("+213")) d = "0" + d.slice(4);
  else if (d.startsWith("00213")) d = "0" + d.slice(5);
  return /^0[567]\d{8}$/.test(d) ? d : null;
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const { ref, phone } = await req.json().catch(() => ({}));
  const p = normPhone(phone);
  if (!ref || !p) return Response.json({ error: "invalid_input" }, { status: 400 });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: order } = await sb.from("orders")
    .select("ref,status,total_dzd,fulfilment,buyer_phone,delivery_address,updated_at,courier_id")
    .eq("ref", String(ref).toUpperCase().trim()).maybeSingle();
  if (!order || order.buyer_phone !== p)
    return Response.json({ error: "not_found" }, { status: 404 });  // رد موحّد لا يسرّب
  const done = order.status === "delivered" || order.status === "refunded";
  const { data: history } = await sb.from("order_status_history")
    .select("status,created_at").eq("order_id", (await sb.from("orders").select("id").eq("ref", order.ref).single()).data.id)
    .order("created_at");
  return Response.json({
    ref: order.ref, status: order.status, total_dzd: order.total_dzd,
    fulfilment: order.fulfilment, updated_at: order.updated_at,
    delivery_address: done ? null : order.delivery_address,
    timeline: history || [],
  });
});
