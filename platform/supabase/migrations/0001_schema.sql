-- ============================================================
-- عندك — Andek Platform · 0001 · Core schema
-- PostgreSQL 15+ / Supabase · PostGIS for geo matching
-- All money in Algerian Dinar (DZD), integer minor = whole DZD.
-- ============================================================
create extension if not exists "pgcrypto";
create extension if not exists "postgis";
create extension if not exists "pg_trgm";

-- ---------- Enums ----------
create type user_role        as enum ('buyer','seller','courier','admin','support');
create type store_status     as enum ('pending_review','active','suspended','closed');
create type verified_tier    as enum ('none','verified','pro');
create type stock_status     as enum ('in_stock','last_items','out_of_stock');
create type fulfilment_type  as enum ('home','pickup');
create type payment_method   as enum ('cash','cib','edahabia','baridimob','wallet');
create type order_status     as enum ('placed','store_confirming','confirmed','preparing',
                                      'courier_searching','courier_assigned','picked_up',
                                      'on_the_way','delivered','cancelled','refunded','failed');
create type dispatch_status  as enum ('offered','accepted','declined','expired','cancelled');
create type ledger_kind      as enum ('topup','payment','refund','cashback','tip_out','adjustment','withdrawal');
create type loyalty_kind     as enum ('earn','spend','referral_bonus','reversal','expiry');
create type complaint_status as enum ('received','under_review','awaiting_party','resolved','closed');
create type doc_status       as enum ('pending','approved','rejected');
create type notif_kind       as enum ('order','dispatch','wallet','complaint','system','promo');

-- ---------- Identity & roles ----------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        user_role not null default 'buyer',
  full_name   text not null check (char_length(full_name) between 2 and 80),
  phone       text not null unique check (phone ~ '^(05|06|07)[0-9]{8}$'),
  avatar_url  text,
  locale      text not null default 'ar',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index profiles_role_idx on public.profiles(role);

create table public.addresses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  label       text not null default 'المنزل',
  wilaya      text not null,
  commune     text not null,
  details     text not null check (char_length(details) <= 300),
  location    geography(Point, 4326),
  is_default  boolean not null default false,
  created_at  timestamptz not null default now()
);
create index addresses_user_idx on public.addresses(user_id);

-- ---------- Catalog ----------
create table public.categories (
  id          text primary key,               -- slug: grocery, pharmacy...
  name_ar     text not null, name_en text, name_fr text,
  icon        text, sort_order int not null default 0, is_active boolean not null default true
);

create table public.stores (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.profiles(id) on delete restrict,
  name          text not null check (char_length(name) between 2 and 120),
  category_id   text not null references public.categories(id),
  description   text check (char_length(description) <= 1000),
  phone         text not null check (phone ~ '^(05|06|07)[0-9]{8}$'),
  wilaya        text not null, commune text not null, address text,
  location      geography(Point, 4326) not null,
  hours         jsonb not null default '{}'::jsonb,   -- {"mon":["08:00","22:00"],...}
  status        store_status not null default 'pending_review',
  verified_tier verified_tier not null default 'none',
  trust_score   numeric(4,1) not null default 0 check (trust_score between 0 and 100),
  rating_avg    numeric(2,1) not null default 0,
  rating_count  int not null default 0,
  cover_url     text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index stores_geo_idx   on public.stores using gist(location);
create index stores_status_idx on public.stores(status, category_id);
create index stores_name_trgm on public.stores using gin(name gin_trgm_ops);

create table public.products (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 160),
  description   text check (char_length(description) <= 2000),
  category_id   text references public.categories(id),
  price_dzd     int not null check (price_dzd >= 0),
  old_price_dzd int check (old_price_dzd is null or old_price_dzd >= 0),
  unit          text not null default 'قطعة',
  image_url     text,
  stock_status  stock_status not null default 'in_stock',
  stock_qty     int check (stock_qty is null or stock_qty >= 0),
  stock_fresh_at timestamptz not null default now(),  -- ختم نضارة المخزون
  is_archived   boolean not null default false,       -- حذف آمن قابل للاسترجاع
  search_vector tsvector generated always as
    (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(description,''))) stored,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index products_store_idx  on public.products(store_id) where not is_archived;
create index products_search_idx on public.products using gin(search_vector);
create index products_name_trgm  on public.products using gin(name gin_trgm_ops);

create table public.inventory_log (
  id          bigint generated always as identity primary key,
  product_id  uuid not null references public.products(id) on delete cascade,
  actor_id    uuid references public.profiles(id),
  old_status  stock_status, new_status stock_status not null,
  old_qty     int, new_qty int,
  created_at  timestamptz not null default now()
);

-- ---------- Couriers ----------
create table public.courier_profiles (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  vehicle        text not null default 'دراجة نارية',
  is_available   boolean not null default false,
  current_loc    geography(Point, 4326),
  loc_updated_at timestamptz,
  rating_avg     numeric(2,1) not null default 0,
  rating_count   int not null default 0,
  completed_count int not null default 0
);
create index courier_geo_idx on public.courier_profiles using gist(current_loc) where is_available;

-- ---------- Orders ----------
create sequence public.order_ref_seq start 1001;
create table public.orders (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default ('A-' || nextval('public.order_ref_seq')),
  buyer_id        uuid not null references public.profiles(id) on delete restrict,
  store_id        uuid not null references public.stores(id) on delete restrict,
  courier_id      uuid references public.profiles(id),
  status          order_status not null default 'placed',
  fulfilment      fulfilment_type not null default 'home',
  payment_method  payment_method not null default 'cash',
  subtotal_dzd    int not null check (subtotal_dzd >= 0),
  delivery_fee_dzd int not null default 0 check (delivery_fee_dzd >= 0),
  discount_dzd    int not null default 0 check (discount_dzd >= 0),
  coupon_code     text,
  wallet_paid_dzd int not null default 0 check (wallet_paid_dzd >= 0),
  tip_dzd         int not null default 0 check (tip_dzd >= 0),
  total_dzd       int not null check (total_dzd >= 0),
  buyer_name      text not null,
  buyer_phone     text not null check (buyer_phone ~ '^(05|06|07)[0-9]{8}$'),
  delivery_address text,                       -- لقطة وقت الطلب
  delivery_loc    geography(Point, 4326),
  is_gift         boolean not null default false,
  gift_recipient  jsonb,                       -- {name, phone, note}
  scheduled_for   timestamptz,
  cashback_credited boolean not null default false,  -- يُقيد عند التسليم فقط
  points_earned   int not null default 0,
  points_spent    int not null default 0,
  cancel_reason   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index orders_buyer_idx   on public.orders(buyer_id, created_at desc);
create index orders_store_idx   on public.orders(store_id, status);
create index orders_courier_idx on public.orders(courier_id, status);
create index orders_status_idx  on public.orders(status, created_at);

create table public.order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,
  name_snapshot text not null,                 -- لقطة الاسم والسعر وقت الطلب
  price_snapshot int not null check (price_snapshot >= 0),
  qty         int not null check (qty > 0),
  unique(order_id, product_id)
);
create index order_items_order_idx on public.order_items(order_id);

create table public.order_status_history (     -- خط زمني للتتبع الحي
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  status      order_status not null,
  actor_id    uuid references public.profiles(id),
  note        text,
  created_at  timestamptz not null default now()
);
create index osh_order_idx on public.order_status_history(order_id, created_at);

create table public.courier_locations (        -- بث الموقع أثناء التوصيل
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  courier_id  uuid not null references public.profiles(id),
  location    geography(Point, 4326) not null,
  created_at  timestamptz not null default now()
);
create index cl_order_idx on public.courier_locations(order_id, created_at desc);

-- ---------- Smart dispatch ----------
create table public.dispatch_offers (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  courier_id  uuid not null references public.profiles(id) on delete cascade,
  radius_m    int not null,                    -- النطاق الذي وُجد فيه
  distance_m  int,
  status      dispatch_status not null default 'offered',
  offered_at  timestamptz not null default now(),
  expires_at  timestamptz not null,            -- مهلة قبول (افتراضي 45 ثانية)
  responded_at timestamptz,
  unique(order_id, courier_id)
);
create index dispatch_open_idx on public.dispatch_offers(status, expires_at);

-- ---------- Wallet & loyalty (Ledger) ----------
create table public.wallet_accounts (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  balance_dzd int not null default 0 check (balance_dzd >= 0),
  updated_at  timestamptz not null default now()
);
create table public.wallet_ledger (            -- سجل مالي إلحاقي غير قابل للتعديل
  id            bigint generated always as identity primary key,
  account_id    uuid not null references public.wallet_accounts(user_id) on delete restrict,
  kind          ledger_kind not null,
  amount_dzd    int not null check (amount_dzd <> 0),   -- موجب إيداع / سالب خصم
  balance_after int not null,
  order_id      uuid references public.orders(id),
  memo          text,
  created_by    uuid references public.profiles(id),
  idempotency_key text unique,                          -- منع التكرار
  created_at    timestamptz not null default now()
);
create index wallet_ledger_account_idx on public.wallet_ledger(account_id, created_at desc);

create table public.loyalty_accounts (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  points      int not null default 0 check (points >= 0),
  referral_code text not null unique,
  referred_by uuid references public.profiles(id),
  updated_at  timestamptz not null default now()
);
create table public.loyalty_ledger (
  id          bigint generated always as identity primary key,
  account_id  uuid not null references public.loyalty_accounts(user_id) on delete restrict,
  kind        loyalty_kind not null,
  points      int not null check (points <> 0),
  balance_after int not null,
  order_id    uuid references public.orders(id),
  memo        text,
  idempotency_key text unique,
  created_at  timestamptz not null default now()
);

create table public.coupons (
  code        text primary key check (code ~ '^[A-Z0-9_]{3,24}$'),
  kind        text not null check (kind in ('percent','fixed','free_delivery')),
  value       int not null check (value >= 0),
  min_subtotal_dzd int not null default 0,
  max_uses    int, per_user_limit int not null default 1,
  starts_at   timestamptz, ends_at timestamptz,
  is_active   boolean not null default true
);
create table public.coupon_redemptions (
  id          bigint generated always as identity primary key,
  code        text not null references public.coupons(code),
  user_id     uuid not null references public.profiles(id),
  order_id    uuid not null references public.orders(id),
  created_at  timestamptz not null default now(),
  unique(code, order_id)
);

-- ---------- Social / comms ----------
create table public.reviews (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid references public.orders(id) on delete set null,
  author_id   uuid not null references public.profiles(id),
  store_id    uuid references public.stores(id) on delete cascade,
  product_id  uuid references public.products(id) on delete cascade,
  courier_id  uuid references public.profiles(id),
  stars       int not null check (stars between 1 and 5),
  body        text check (char_length(body) <= 1000),
  created_at  timestamptz not null default now(),
  check (store_id is not null or product_id is not null or courier_id is not null)
);
create table public.favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create table public.conversations (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null unique references public.orders(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create table public.messages (
  id          bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id   uuid not null references public.profiles(id),
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index messages_conv_idx on public.messages(conversation_id, created_at);
create table public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  kind        notif_kind not null,
  title       text not null, body text,
  data        jsonb not null default '{}'::jsonb,
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index notif_user_idx on public.notifications(user_id, is_read, created_at desc);

-- ---------- Governance: complaints, support, verification ----------
create sequence public.complaint_ref_seq start 5001;
create table public.complaints (
  id          uuid primary key default gen_random_uuid(),
  ref         text not null unique default ('CMP-' || nextval('public.complaint_ref_seq')),
  order_id    uuid references public.orders(id) on delete set null,
  complainant_id uuid not null references public.profiles(id),
  against_store_id uuid references public.stores(id),
  against_courier_id uuid references public.profiles(id),
  category    text not null check (category in
    ('late_delivery','product_issue','price_dispute','conduct','payment_issue','other')),
  body        text not null check (char_length(body) between 10 and 3000),
  status      complaint_status not null default 'received',
  resolution  text,
  assigned_to uuid references public.profiles(id),
  sla_due_at  timestamptz not null default (now() + interval '48 hours'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index complaints_status_idx on public.complaints(status, created_at);

create sequence public.support_ref_seq start 7001;
create table public.support_messages (
  id          uuid primary key default gen_random_uuid(),
  ref         text not null unique default ('MSG-' || nextval('public.support_ref_seq')),
  name        text not null, phone text not null, topic text,
  body        text not null check (char_length(body) between 3 and 3000),
  user_id     uuid references public.profiles(id),
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);
create table public.verification_documents (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  doc_type    text not null,                    -- id_card | trade_register | vehicle
  file_url    text not null,                    -- رابط تخزين سحابي، لا Base64 أبداً
  status      doc_status not null default 'pending',
  reviewed_by uuid references public.profiles(id),
  review_note text,
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz
);
create table public.media_assets (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id),
  url         text not null, thumb_url text,
  kind        text not null default 'image',
  bytes       int, width int, height int,
  created_at  timestamptz not null default now()
);

-- ---------- Immutable audit log ----------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles(id),
  actor_role  user_role,
  action      text not null,                    -- order.status_changed, wallet.cashback...
  entity      text not null, entity_id text,
  details     jsonb not null default '{}'::jsonb,
  ip_address  inet,
  created_at  timestamptz not null default now()
);
create index audit_entity_idx on public.audit_log(entity, entity_id, created_at desc);
create index audit_actor_idx  on public.audit_log(actor_id, created_at desc);
