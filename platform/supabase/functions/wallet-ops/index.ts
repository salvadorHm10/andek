// عندك — Andek · Edge Function: wallet-ops (admin only)
// تعديلات إدارية على المحفظة تمر حصراً عبر wallet_apply وتُدقَّق.
import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const auth = req.headers.get("Authorization") || "";
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: me } = await userClient.auth.getUser();
  if (!me?.user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { data: profile } = await userClient.from("profiles").select("role").eq("id", me.user.id).single();
  if (profile?.role !== "admin") return Response.json({ error: "admin_only" }, { status: 403 });

  const { user_id, amount_dzd, memo, idempotency_key } = await req.json().catch(() => ({}));
  if (!user_id || !Number.isInteger(amount_dzd) || amount_dzd === 0 || !idempotency_key)
    return Response.json({ error: "invalid_payload" }, { status: 400 });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: balance, error } = await sb.rpc("wallet_apply", {
    p_user: user_id, p_kind: "adjustment", p_amount: amount_dzd,
    p_memo: memo || "تعديل إداري", p_idem: idempotency_key,
  });
  if (error) return Response.json({ error: error.message }, { status: 400 });
  await sb.rpc("audit", { p_action: "wallet.adjustment", p_entity: "wallet_accounts",
    p_entity_id: user_id, p_details: { amount_dzd, memo: memo || null } });
  return Response.json({ ok: true, balance_dzd: balance });
});
