// عندك — Andek · Edge Function: dispatch
// يُستدعى بعد تأكيد المحل للطلب. يطابق أقرب موصّل متاح ضمن
// أنصاف أقطار متدرجة، ويعيد التوجيه عند الرفض/انتهاء المهلة.
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (auto-injected)
import { createClient } from "jsr:@supabase/supabase-js@2";

const RADII = [1500, 3000, 5000, 8000, 12000];
const OFFER_TTL_S = 45;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const { order_id } = await req.json().catch(() => ({}));
  if (!order_id) return Response.json({ error: "order_id required" }, { status: 400 });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: order } = await sb.from("orders").select("id,status").eq("id", order_id).single();
  if (!order) return Response.json({ error: "order_not_found" }, { status: 404 });
  if (!["confirmed", "preparing", "courier_searching"].includes(order.status))
    return Response.json({ error: "order_not_dispatchable", status: order.status }, { status: 409 });

  await sb.from("orders").update({ status: "courier_searching" }).eq("id", order_id);
  const { data: offered } = await sb.from("dispatch_offers").select("courier_id").eq("order_id", order_id);
  const tried = new Set((offered || []).map((o) => o.courier_id));

  for (const radius of RADII) {
    const { data: cands } = await sb.rpc("dispatch_candidates", { p_order: order_id, p_radius_m: radius });
    const next = (cands || []).find((c) => !tried.has(c.courier_id));
    if (!next) continue;
    const expires = new Date(Date.now() + OFFER_TTL_S * 1000).toISOString();
    const { data: offer, error } = await sb.from("dispatch_offers").insert({
      order_id, courier_id: next.courier_id, radius_m: radius,
      distance_m: next.distance_m, expires_at: expires,
    }).select().single();
    if (error) return Response.json({ error: error.message }, { status: 500 });
    await sb.from("notifications").insert({
      user_id: next.courier_id, kind: "dispatch",
      title: "طلب توصيل جديد قريب منك",
      body: "لديك 45 ثانية للقبول قبل إعادة التوجيه لموصّل آخر.",
      data: { order_id, offer_id: offer.id },
    });
    return Response.json({ offered: true, offer_id: offer.id, radius_m: radius });
  }
  await sb.from("orders").update({ status: "failed" }).eq("id", order_id);
  return Response.json({ offered: false, reason: "no_courier_available" });
});
