-- ============================================================
-- عندك — Andek · 0003 · Row-Level Security (RBAC at the row level)
-- Principle: the database itself refuses cross-user access,
-- even if the frontend is compromised.
-- ============================================================

create or replace function public.current_role()
returns user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() $$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role() in ('admin','support'), false) $$;
create or replace function public.owns_store(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.stores where id = p_store and owner_id = auth.uid()) $$;
create or replace function public.is_order_party(p_order uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.orders o where o.id = p_order and
    (o.buyer_id = auth.uid() or o.courier_id = auth.uid()
     or public.owns_store(o.store_id) or public.is_admin())) $$;

-- منع تصعيد الصلاحيات: لا أحد يغيّر دوره بنفسه
create or replace function public.profiles_role_guard() returns trigger
language plpgsql as $$ begin
  if new.role is distinct from old.role and not public.is_admin()
     and auth.uid() is not null then
    raise exception 'role change requires admin';
  end if; return new; end $$;
create trigger profiles_role_guard_trg before update on public.profiles
  for each row execute function public.profiles_role_guard();

do $$ declare t text; begin
  foreach t in array array['profiles','addresses','categories','stores','products',
    'inventory_log','courier_profiles','orders','order_items','order_status_history',
    'courier_locations','dispatch_offers','wallet_accounts','wallet_ledger',
    'loyalty_accounts','loyalty_ledger','coupons','coupon_redemptions','reviews',
    'favorites','conversations','messages','notifications','complaints',
    'support_messages','verification_documents','media_assets','audit_log']
  loop execute format('alter table public.%I enable row level security', t); end loop;
end $$;

-- profiles
create policy profiles_self_read   on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy profiles_self_update on public.profiles for update
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
create policy profiles_insert_self on public.profiles for insert
  with check (id = auth.uid());

-- addresses (خاصة بالكامل)
create policy addresses_own on public.addresses for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

-- categories
create policy categories_read on public.categories for select using (true);
create policy categories_admin_write on public.categories for all
  using (public.is_admin()) with check (public.is_admin());

-- stores: القراءة العامة للمحلات النشطة فقط؛ المالك يرى محله دائماً
create policy stores_read on public.stores for select
  using (status = 'active' or owner_id = auth.uid() or public.is_admin());
create policy stores_insert on public.stores for insert
  with check (owner_id = auth.uid() and public.current_role() in ('seller','admin'));
create policy stores_update on public.stores for update
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

-- products: العامة غير المؤرشفة من محلات نشطة؛ البائع يدير منتجاته
create policy products_read on public.products for select using (
  (not is_archived and exists(select 1 from public.stores s
     where s.id = store_id and s.status = 'active'))
  or public.owns_store(store_id) or public.is_admin());
create policy products_write on public.products for all
  using (public.owns_store(store_id) or public.is_admin())
  with check (public.owns_store(store_id) or public.is_admin());
create policy inv_log_read on public.inventory_log for select using (
  exists(select 1 from public.products p where p.id = product_id
         and public.owns_store(p.store_id)) or public.is_admin());
create policy inv_log_insert on public.inventory_log for insert
  with check (actor_id = auth.uid());

-- couriers
create policy courier_self on public.courier_profiles for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

-- orders: كل طرف يرى طلباته فقط
create policy orders_read on public.orders for select using (
  buyer_id = auth.uid() or courier_id = auth.uid()
  or public.owns_store(store_id) or public.is_admin());
create policy orders_insert on public.orders for insert
  with check (buyer_id = auth.uid() and status = 'placed');
create policy orders_update_buyer on public.orders for update
  using (buyer_id = auth.uid()) with check (buyer_id = auth.uid() and status = 'cancelled');
create policy orders_update_seller on public.orders for update
  using (public.owns_store(store_id))
  with check (public.owns_store(store_id) and status in
    ('store_confirming','confirmed','preparing','courier_searching','cancelled','failed'));
create policy orders_update_courier on public.orders for update
  using (courier_id = auth.uid())
  with check (courier_id = auth.uid() and status in
    ('courier_assigned','picked_up','on_the_way','delivered'));
create policy orders_update_admin on public.orders for update
  using (public.is_admin()) with check (public.is_admin());

create policy items_read on public.order_items for select
  using (public.is_order_party(order_id));
create policy items_insert on public.order_items for insert
  with check (exists(select 1 from public.orders o
              where o.id = order_id and o.buyer_id = auth.uid()));
create policy osh_read on public.order_status_history for select
  using (public.is_order_party(order_id));
create policy cl_insert on public.courier_locations for insert
  with check (courier_id = auth.uid());
create policy cl_read on public.courier_locations for select
  using (courier_id = auth.uid() or public.is_order_party(order_id));

-- dispatch: الموصّل يرى عروضه ويرد عليها فقط
create policy dispatch_read on public.dispatch_offers for select
  using (courier_id = auth.uid() or public.is_admin());
create policy dispatch_respond on public.dispatch_offers for update
  using (courier_id = auth.uid())
  with check (courier_id = auth.uid() and status in ('accepted','declined'));

-- wallet & loyalty: قراءة للمالك فقط — الكتابة عبر دوال الخادم حصراً
create policy wallet_read on public.wallet_accounts for select
  using (user_id = auth.uid() or public.is_admin());
create policy wallet_ledger_read on public.wallet_ledger for select
  using (account_id = auth.uid() or public.is_admin());
create policy loyalty_read on public.loyalty_accounts for select
  using (user_id = auth.uid() or public.is_admin());
create policy loyalty_ledger_read on public.loyalty_ledger for select
  using (account_id = auth.uid() or public.is_admin());

-- coupons
create policy coupons_read on public.coupons for select
  using (is_active or public.is_admin());
create policy coupons_admin on public.coupons for all
  using (public.is_admin()) with check (public.is_admin());
create policy redeem_own on public.coupon_redemptions for all
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid());

-- reviews & favorites
create policy reviews_read on public.reviews for select using (true);
create policy reviews_insert on public.reviews for insert
  with check (author_id = auth.uid());
create policy reviews_update_own on public.reviews for update
  using (author_id = auth.uid() or public.is_admin());
create policy favorites_own on public.favorites for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- chat: أطراف الطلب فقط
create policy conv_read on public.conversations for select
  using (public.is_order_party(order_id));
create policy msg_read on public.messages for select using (
  exists(select 1 from public.conversations c where c.id = conversation_id
         and public.is_order_party(c.order_id)));
create policy msg_insert on public.messages for insert with check (
  sender_id = auth.uid() and exists(
    select 1 from public.conversations c where c.id = conversation_id
    and public.is_order_party(c.order_id)));

-- notifications
create policy notif_own on public.notifications for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- complaints: المشتكي يرى شكواه؛ الإدارة تعالج
create policy complaints_insert on public.complaints for insert
  with check (complainant_id = auth.uid());
create policy complaints_read on public.complaints for select
  using (complainant_id = auth.uid() or public.is_admin());
create policy complaints_admin_update on public.complaints for update
  using (public.is_admin()) with check (public.is_admin());

-- support: الإرسال مفتوح (نموذج تواصل عمومي) والقراءة للإدارة
create policy support_insert on public.support_messages for insert with check (true);
create policy support_admin on public.support_messages for all
  using (public.is_admin()) with check (public.is_admin());

-- verification documents: سرية — المالك والإدارة فقط
create policy docs_own on public.verification_documents for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy media_own on public.media_assets for all
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid());

-- audit: قراءة إدارية فقط، ولا كتابة من العملاء إطلاقاً
create policy audit_admin_read on public.audit_log for select
  using (public.is_admin());
