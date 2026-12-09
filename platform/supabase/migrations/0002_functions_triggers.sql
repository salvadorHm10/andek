-- ============================================================
-- عندك — Andek · 0002 · Functions, triggers, ledger engine
-- ============================================================

-- ---------- updated_at ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['profiles','stores','products','orders','complaints',
                           'wallet_accounts','loyalty_accounts','courier_profiles']
  loop execute format('create trigger %I_touch before update on public.%I
                       for each row execute function public.touch_updated_at()', t, t);
  end loop; end $$;

-- ---------- Immutability: ledgers + audit ----------
create or replace function public.forbid_mutation() returns trigger
language plpgsql as $$ begin
  raise exception 'immutable table: % cannot be modified', tg_table_name;
end $$;
create trigger wallet_ledger_immutable  before update or delete on public.wallet_ledger
  for each row execute function public.forbid_mutation();
create trigger loyalty_ledger_immutable before update or delete on public.loyalty_ledger
  for each row execute function public.forbid_mutation();
create trigger audit_log_immutable      before update or delete on public.audit_log
  for each row execute function public.forbid_mutation();

-- ---------- Audit helper ----------
create or replace function public.audit(p_action text, p_entity text, p_entity_id text,
                                        p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(actor_id, actor_role, action, entity, entity_id, details)
  values (auth.uid(),
          (select role from public.profiles where id = auth.uid()),
          p_action, p_entity, p_entity_id, coalesce(p_details,'{}'::jsonb));
end $$;

-- ---------- Wallet: single entry point (idempotent, atomic) ----------
create or replace function public.wallet_apply(
  p_user uuid, p_kind ledger_kind, p_amount int, p_order uuid default null,
  p_memo text default null, p_idem text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_bal int; v_new int;
begin
  if p_amount = 0 then raise exception 'amount must be non-zero'; end if;
  if p_idem is not null and exists
     (select 1 from public.wallet_ledger where idempotency_key = p_idem) then
     select balance_dzd into v_bal from public.wallet_accounts where user_id = p_user;
     return v_bal;  -- إعادة آمنة: لا تكرار
  end if;
  insert into public.wallet_accounts(user_id) values (p_user)
    on conflict (user_id) do nothing;
  select balance_dzd into v_bal from public.wallet_accounts
    where user_id = p_user for update;
  v_new := v_bal + p_amount;
  if v_new < 0 then raise exception 'insufficient wallet balance'; end if;
  update public.wallet_accounts set balance_dzd = v_new where user_id = p_user;
  insert into public.wallet_ledger(account_id, kind, amount_dzd, balance_after,
                                   order_id, memo, created_by, idempotency_key)
  values (p_user, p_kind, p_amount, v_new, p_order, p_memo, auth.uid(), p_idem);
  return v_new;
end $$;

-- ---------- Loyalty points (idempotent) ----------
create or replace function public.loyalty_apply(
  p_user uuid, p_kind loyalty_kind, p_points int, p_order uuid default null,
  p_memo text default null, p_idem text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_bal int; v_new int;
begin
  if p_points = 0 then raise exception 'points must be non-zero'; end if;
  if p_idem is not null and exists
     (select 1 from public.loyalty_ledger where idempotency_key = p_idem) then
     select points into v_bal from public.loyalty_accounts where user_id = p_user;
     return coalesce(v_bal, 0);
  end if;
  insert into public.loyalty_accounts(user_id, referral_code)
  values (p_user, upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)))
    on conflict (user_id) do nothing;
  select points into v_bal from public.loyalty_accounts where user_id = p_user for update;
  v_new := v_bal + p_points;
  if v_new < 0 then raise exception 'insufficient points'; end if;
  update public.loyalty_accounts set points = v_new where user_id = p_user;
  insert into public.loyalty_ledger(account_id, kind, points, balance_after,
                                    order_id, memo, idempotency_key)
  values (p_user, p_kind, p_points, v_new, p_order, p_memo, p_idem);
  return v_new;
end $$;

-- ---------- Order status machine + side effects ----------
create or replace function public.orders_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_valid boolean;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    v_valid := case old.status
      when 'placed'            then new.status in ('store_confirming','confirmed','cancelled')
      when 'store_confirming'  then new.status in ('confirmed','cancelled','failed')
      when 'confirmed'         then new.status in ('preparing','courier_searching','cancelled')
      when 'preparing'         then new.status in ('courier_searching','cancelled')
      when 'courier_searching' then new.status in ('courier_assigned','failed','cancelled')
      when 'courier_assigned'  then new.status in ('picked_up','courier_searching','cancelled')
      when 'picked_up'         then new.status in ('on_the_way','delivered')
      when 'on_the_way'        then new.status in ('delivered')
      when 'delivered'         then new.status in ('refunded')
      else false end;
    if not v_valid then
      raise exception 'invalid order transition % -> %', old.status, new.status;
    end if;
    insert into public.order_status_history(order_id, status, actor_id)
    values (new.id, new.status, auth.uid());
    perform public.audit('order.status_changed','orders', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status));

    -- الكاش باك 2% يُقيد عند التسليم فقط، مرة واحدة (سلامة مالية)
    if new.status = 'delivered' and not coalesce(old.cashback_credited, false) then
      if new.subtotal_dzd > 0 then
        perform public.wallet_apply(new.buyer_id, 'cashback',
          floor(new.subtotal_dzd * 0.02)::int, new.id,
          'كاش باك 2% — طلب ' || new.ref, 'cashback:' || new.id);
      end if;
      perform public.loyalty_apply(new.buyer_id, 'earn',
        greatest(1, floor(new.subtotal_dzd / 100))::int, new.id,
        'نقاط طلب ' || new.ref, 'points:' || new.id);
      new.cashback_credited := true;
      new.points_earned := greatest(1, floor(new.subtotal_dzd / 100))::int;
      update public.courier_profiles
        set completed_count = completed_count + 1
        where user_id = new.courier_id;
    end if;

    -- إلغاء قبل الاستلام: استرجاع كامل للمحفظة وعكس النقاط المكتسبة
    if new.status = 'cancelled' and old.status in
       ('placed','store_confirming','confirmed','preparing','courier_searching','courier_assigned')
       and coalesce(old.wallet_paid_dzd,0) > 0 then
      perform public.wallet_apply(new.buyer_id, 'refund', old.wallet_paid_dzd,
        new.id, 'استرجاع إلغاء طلب ' || new.ref, 'refund-cancel:' || new.id);
    end if;
  end if;
  return new;
end $$;
create trigger orders_guard_trg before update on public.orders
  for each row execute function public.orders_guard();

-- ---------- Geo helpers ----------
create or replace function public.distance_m(a geography, b geography)
returns int language sql immutable as $$ select st_distance(a, b)::int $$;

create or replace function public.delivery_fee(p_distance_m int, p_fulfilment fulfilment_type)
returns int language sql immutable as $$
  select case when p_fulfilment = 'pickup' then 0
              when p_distance_m <= 2000 then 100
              when p_distance_m <= 5000 then 200
              else 300 end $$;

create or replace function public.store_is_open(p_hours jsonb, p_at timestamptz default now())
returns boolean language plpgsql stable as $$
declare v_day text; v_slot jsonb; v_now time; v_open time; v_close time;
begin
  v_day := lower(to_char(p_at at time zone 'Africa/Algiers', 'Dy'));
  v_slot := p_hours -> v_day;
  if v_slot is null or jsonb_array_length(v_slot) < 2 then return false; end if;
  v_now := (p_at at time zone 'Africa/Algiers')::time;
  v_open := (v_slot ->> 0)::time; v_close := (v_slot ->> 1)::time;
  if v_close > v_open then return v_now between v_open and v_close;
  else return v_now >= v_open or v_now <= v_close; end if;  -- دوام يعبر منتصف الليل
end $$;

-- ---------- Dispatch candidates: nearest available couriers in radius ----------
create or replace function public.dispatch_candidates(p_order uuid, p_radius_m int)
returns table(courier_id uuid, distance_m int)
language sql security definer set search_path = public as $$
  select cp.user_id, st_distance(s.location, cp.current_loc)::int
  from public.orders o
  join public.stores s on s.id = o.store_id
  join public.courier_profiles cp
    on cp.is_available and cp.current_loc is not null
   and st_dwithin(s.location, cp.current_loc, p_radius_m)
  where o.id = p_order
    and not exists (select 1 from public.dispatch_offers d
                    where d.order_id = o.id and d.courier_id = cp.user_id)
  order by st_distance(s.location, cp.current_loc)
  limit 10 $$;

-- ---------- Privacy: mask contact data after delivery ----------
create or replace function public.mask_phone(p text)
returns text language sql immutable as $$
  select case when p is null then null
              else substr(p,1,4) || '••••' || substr(p,9,2) end $$;
