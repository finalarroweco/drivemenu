-- ===== Loyalty & customers (service 'loyalty') =====
alter table public.restaurants
  add column loyalty_stamps_needed int not null default 8 check (loyalty_stamps_needed between 2 and 50),
  add column loyalty_min_order numeric(10,3) not null default 0 check (loyalty_min_order >= 0),
  add column loyalty_reward_kind text not null default 'amount' check (loyalty_reward_kind in ('amount','percent')),
  add column loyalty_reward_value numeric(10,3) not null default 1 check (loyalty_reward_value > 0),
  add column loyalty_reward_days int not null default 30 check (loyalty_reward_days between 1 and 365);
grant update (loyalty_stamps_needed, loyalty_min_order, loyalty_reward_kind, loyalty_reward_value, loyalty_reward_days) on public.restaurants to authenticated;

alter table public.coupons add column source text not null default 'manual' check (source in ('manual','loyalty'));

create table public.customers (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  phone_key text not null,            -- last 8 digits, how a customer is recognised
  phone text not null,
  name text,
  orders_count int not null default 0,
  total_spent numeric(12,3) not null default 0,
  stamps int not null default 0,
  rewards_earned int not null default 0,
  first_order_at timestamptz not null default now(),
  last_order_at timestamptz not null default now(),
  primary key (restaurant_id, phone_key)
);
create index on public.customers(restaurant_id, last_order_at desc);
alter table public.customers enable row level security;
create policy "members read customers" on public.customers for select to authenticated using (public.is_member(restaurant_id));
revoke insert, update, delete on public.customers from anon, authenticated;

create table public.loyalty_rewards (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  phone_key text not null,
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.loyalty_rewards(restaurant_id, phone_key);
alter table public.loyalty_rewards enable row level security;
create policy "members read rewards" on public.loyalty_rewards for select to authenticated using (public.is_member(restaurant_id));
revoke insert, update, delete on public.loyalty_rewards from anon, authenticated;

create or replace function public.phone_key(p text) returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 8), '')
$$;

-- a finished order counts as a visit; with loyalty on it also earns a stamp, and every N stamps a one-time reward code
create or replace function public.tg_orders_loyalty()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.restaurants; k text; c public.customers; v_code text; v_coupon uuid;
begin
  if new.status <> 'completed' or old.status = 'completed' then return new; end if;
  k := public.phone_key(new.customer_phone);
  if k is null or length(k) < 7 or not public.service_active(new.restaurant_id, 'loyalty') then return new; end if;
  select * into r from public.restaurants where id = new.restaurant_id;
  insert into public.customers as cu (restaurant_id, phone_key, phone, name, orders_count, total_spent, stamps, first_order_at, last_order_at)
  values (r.id, k, new.customer_phone, new.customer_name, 1, new.total, case when new.total >= r.loyalty_min_order then 1 else 0 end, now(), now())
  on conflict (restaurant_id, phone_key) do update set
    orders_count = cu.orders_count + 1, total_spent = cu.total_spent + excluded.total_spent,
    stamps = cu.stamps + excluded.stamps, name = coalesce(excluded.name, cu.name), phone = excluded.phone, last_order_at = now()
  returning * into c;
  if c.stamps >= r.loyalty_stamps_needed then
    loop
      v_code := 'R' || upper(substr(translate(encode(gen_random_bytes(8), 'base64'), '+/=0O1Il', ''), 1, 6));
      exit when length(v_code) = 7 and not exists (select 1 from public.coupons where restaurant_id = r.id and code = v_code);
    end loop;
    insert into public.coupons(restaurant_id, code, kind, value, min_order, max_discount, ends_at, max_uses, per_phone_limit, is_active, source)
    values (r.id, v_code, case when r.loyalty_reward_kind = 'percent' then 'percent' else 'amount' end, r.loyalty_reward_value, 0, null,
            now() + make_interval(days => r.loyalty_reward_days), 1, 1, true, 'loyalty')
    returning id into v_coupon;
    insert into public.loyalty_rewards(restaurant_id, phone_key, coupon_id, order_id) values (r.id, k, v_coupon, new.id);
    update public.customers set stamps = stamps - r.loyalty_stamps_needed, rewards_earned = rewards_earned + 1
     where restaurant_id = r.id and phone_key = k;
  end if;
  return new;
end $$;
create trigger orders_loyalty after update of status on public.orders for each row execute function public.tg_orders_loyalty();
revoke execute on function public.tg_orders_loyalty() from public, anon, authenticated;

-- loyalty card for the customer's own order page (needs the order token)
create or replace function public.order_loyalty(p_order uuid, p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o public.orders; r public.restaurants; c public.customers; k text;
begin
  select * into o from public.orders where id = p_order and access_token = p_token;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if not public.service_active(o.restaurant_id, 'loyalty') then return null; end if;
  k := public.phone_key(o.customer_phone);
  if k is null or length(k) < 7 then return null; end if;
  select * into r from public.restaurants where id = o.restaurant_id;
  select * into c from public.customers where restaurant_id = r.id and phone_key = k;
  return jsonb_build_object('stamps', coalesce(c.stamps, 0), 'needed', r.loyalty_stamps_needed, 'min_order', r.loyalty_min_order,
    'reward_kind', r.loyalty_reward_kind, 'reward_value', r.loyalty_reward_value, 'currency', r.currency,
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('code', cp.code, 'kind', cp.kind, 'value', cp.value, 'ends_at', cp.ends_at) order by lr.created_at desc)
       from public.loyalty_rewards lr join public.coupons cp on cp.id = lr.coupon_id
      where lr.restaurant_id = r.id and lr.phone_key = k and cp.is_active and (cp.ends_at is null or cp.ends_at > now())
        and not exists (select 1 from public.orders x where x.coupon_id = cp.id and x.status not in ('cancelled','awaiting_payment'))), '[]'::jsonb));
end $$;
revoke execute on function public.order_loyalty(uuid, uuid) from public;
grant execute on function public.order_loyalty(uuid, uuid) to anon, authenticated;
revoke execute on function public.phone_key(text) from anon;
