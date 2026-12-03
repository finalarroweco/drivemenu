alter table public.restaurants add column vat_rate numeric(5,2) not null default 0 check (vat_rate between 0 and 30),
  add column vat_number text, add column receipt_footer text check (receipt_footer is null or length(receipt_footer) <= 200);
grant update (vat_rate, vat_number, receipt_footer) on public.restaurants to authenticated;

create table public.pos_shifts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  opened_by uuid references auth.users(id) on delete set null,
  opened_at timestamptz not null default now(),
  opening_cash numeric(10,3) not null default 0 check (opening_cash >= 0),
  closed_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz,
  closing_cash numeric(10,3),
  expected_cash numeric(10,3),
  note text
);
create unique index pos_one_open_shift on public.pos_shifts(restaurant_id) where closed_at is null;
create index on public.pos_shifts(restaurant_id, opened_at desc);
alter table public.pos_shifts enable row level security;
create policy "members read shifts" on public.pos_shifts for select to authenticated using (public.is_member(restaurant_id));
revoke insert, update, delete on public.pos_shifts from anon, authenticated;

alter table public.orders add column vat_amount numeric(10,3) not null default 0,
  add column shift_id uuid references public.pos_shifts(id) on delete set null,
  add column cashier_id uuid references auth.users(id) on delete set null,
  add column tendered numeric(10,3), add column change_due numeric(10,3);
create index orders_shift on public.orders(shift_id) where shift_id is not null;

create or replace function public.tg_orders_vat()
returns trigger language plpgsql set search_path = public as $$
declare v_rate numeric;
begin
  select vat_rate into v_rate from public.restaurants where id = new.restaurant_id;
  new.vat_amount := round(coalesce(new.total,0) * coalesce(v_rate,0) / (100 + coalesce(v_rate,0)), 3);
  return new;
end $$;
create trigger orders_vat before insert or update of total on public.orders for each row execute function public.tg_orders_vat();
revoke execute on function public.tg_orders_vat() from public, anon, authenticated;

create or replace function public.pos_shift_summary(p_shift uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.pos_shifts; v jsonb;
begin
  select * into s from public.pos_shifts where id = p_shift;
  if not found or not public.is_member(s.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  select jsonb_build_object(
    'id', s.id, 'opened_at', s.opened_at, 'closed_at', s.closed_at, 'opening_cash', s.opening_cash,
    'closing_cash', s.closing_cash, 'note', s.note,
    'opened_by', (select email from auth.users where id = s.opened_by),
    'orders', count(*) filter (where o.status <> 'cancelled'),
    'cancelled', count(*) filter (where o.status = 'cancelled'),
    'cash_sales', coalesce(sum(o.total) filter (where o.status <> 'cancelled' and o.payment_method = 'cash'), 0),
    'card_sales', coalesce(sum(o.total) filter (where o.status <> 'cancelled' and o.payment_method = 'card'), 0),
    'total_sales', coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0),
    'vat', coalesce(sum(o.vat_amount) filter (where o.status <> 'cancelled'), 0),
    'discounts', coalesce(sum(o.discount) filter (where o.status <> 'cancelled'), 0),
    'expected_cash', s.opening_cash + coalesce(sum(o.total) filter (where o.status <> 'cancelled' and o.payment_method = 'cash'), 0),
    'by_type', coalesce((select jsonb_object_agg(order_type, n) from (select order_type, count(*) n from public.orders x where x.shift_id = s.id and x.status <> 'cancelled' group by 1) z), '{}'::jsonb)
  ) into v
  from public.orders o where o.shift_id = s.id;
  return v;
end $$;

create or replace function public.pos_open_shift(p_restaurant uuid, p_opening_cash numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_member(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  if not public.service_active(p_restaurant, 'pos') then raise exception 'SERVICE_INACTIVE'; end if;
  if exists (select 1 from public.pos_shifts where restaurant_id = p_restaurant and closed_at is null) then raise exception 'SHIFT_ALREADY_OPEN'; end if;
  insert into public.pos_shifts(restaurant_id, opened_by, opening_cash) values (p_restaurant, auth.uid(), greatest(coalesce(p_opening_cash,0),0)) returning id into v;
  return public.pos_shift_summary(v);
end $$;

create or replace function public.pos_current_shift(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_member(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  select id into v from public.pos_shifts where restaurant_id = p_restaurant and closed_at is null;
  if v is null then return null; end if;
  return public.pos_shift_summary(v);
end $$;

create or replace function public.pos_close_shift(p_shift uuid, p_closing_cash numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.pos_shifts; v jsonb;
begin
  select * into s from public.pos_shifts where id = p_shift for update;
  if not found or not public.is_member(s.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if s.closed_at is not null then raise exception 'SHIFT_CLOSED'; end if;
  v := public.pos_shift_summary(s.id);
  update public.pos_shifts set closed_at = now(), closed_by = auth.uid(), closing_cash = greatest(coalesce(p_closing_cash,0),0),
         expected_cash = (v->>'expected_cash')::numeric, note = left(p_note, 300) where id = s.id;
  return public.pos_shift_summary(s.id);
end $$;

create or replace function public.pos_create_order(p_restaurant uuid, p_items jsonb, p_meta jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.restaurants; v_shift uuid; v_order uuid; v_number int; v_subtotal numeric(10,3) := 0; v_item jsonb; m public.menu_items;
  v_qty int; g jsonb; ch jsonb; v_sel jsonb; v_extra numeric(10,3); v_snap jsonb; v_cid text; v_method text; v_disc numeric(10,3);
  v_total numeric(10,3); v_tendered numeric(10,3); v_kitchen boolean; v_token uuid;
begin
  select * into r from public.restaurants where id = p_restaurant;
  if not found or not public.is_member(r.id) then raise exception 'NOT_ALLOWED'; end if;
  if not public.service_active(r.id, 'pos') then raise exception 'SERVICE_INACTIVE'; end if;
  select id into v_shift from public.pos_shifts where restaurant_id = r.id and closed_at is null;
  if v_shift is null then raise exception 'NO_OPEN_SHIFT'; end if;
  v_method := coalesce(p_meta->>'payment_method', 'cash');
  if v_method not in ('cash','card') then raise exception 'BAD_PAYMENT_METHOD'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_CART'; end if;
  if jsonb_array_length(p_items) > 60 then raise exception 'CART_TOO_LARGE'; end if;
  v_kitchen := coalesce((p_meta->>'send_to_kitchen')::boolean, false);

  perform pg_advisory_xact_lock(hashtext(r.id::text));
  select coalesce(max(order_number), 0) + 1 into v_number from public.orders
   where restaurant_id = r.id and (created_at at time zone r.timezone)::date = (now() at time zone r.timezone)::date;

  insert into public.orders(restaurant_id, order_number, order_type, table_label, customer_name, customer_phone, notes, subtotal, total, currency,
     status, payment_status, payment_method, payment_provider, paid_at, accepted_at, completed_at, ready_at, shift_id, cashier_id, estimated_minutes)
  values (r.id, v_number, 'counter', left(nullif(trim(p_meta->>'table_label'),''), 20), left(nullif(trim(p_meta->>'customer_name'),''), 60),
     left(nullif(trim(p_meta->>'customer_phone'),''), 20), left(nullif(trim(p_meta->>'notes'),''), 300), 0, 0, r.currency,
     case when v_kitchen then 'preparing' else 'completed' end, 'paid', v_method, 'pos', now(), now(),
     case when v_kitchen then null else now() end, case when v_kitchen then null else now() end, v_shift, auth.uid(), case when v_kitchen then r.base_prep_minutes end)
  returning id, access_token into v_order, v_token;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'BAD_QTY'; end if;
    select * into m from public.menu_items where id = (v_item->>'id')::uuid and restaurant_id = r.id;
    if not found then raise exception 'ITEM_NOT_FOUND'; end if;
    v_extra := 0; v_snap := '[]'::jsonb;
    for g in select * from jsonb_array_elements(coalesce(m.options, '[]'::jsonb)) loop
      v_sel := coalesce(v_item->'options'->(g->>'id'), '[]'::jsonb);
      if jsonb_typeof(v_sel) <> 'array' then raise exception 'BAD_OPTIONS'; end if;
      if coalesce(g->>'type', 'single') = 'single' and jsonb_array_length(v_sel) > 1 then raise exception 'BAD_OPTIONS'; end if;
      for v_cid in select jsonb_array_elements_text(v_sel) loop
        select c into ch from jsonb_array_elements(g->'choices') c where c->>'id' = v_cid;
        if ch is null then raise exception 'BAD_OPTIONS'; end if;
        v_extra := v_extra + coalesce((ch->>'price')::numeric, 0);
        v_snap := v_snap || jsonb_build_array(jsonb_build_object('group_ar', g->>'name_ar', 'group_en', g->>'name_en',
          'name_ar', ch->>'name_ar', 'name_en', ch->>'name_en', 'price', coalesce((ch->>'price')::numeric, 0)));
        ch := null;
      end loop;
    end loop;
    insert into public.order_items(order_id, menu_item_id, name_ar, name_en, unit_price, qty, line_total, prep_minutes, options, note)
    values (v_order, m.id, m.name_ar, m.name_en, m.price + v_extra, v_qty, (m.price + v_extra) * v_qty, m.prep_minutes, v_snap, left(nullif(trim(v_item->>'note'), ''), 140));
    v_subtotal := v_subtotal + (m.price + v_extra) * v_qty;
  end loop;

  v_disc := least(greatest(coalesce((p_meta->>'discount')::numeric, 0), 0), v_subtotal);
  v_total := v_subtotal - v_disc;
  v_tendered := case when v_method = 'cash' then nullif((p_meta->>'tendered')::numeric, 0) end;
  if v_tendered is not null and v_tendered < v_total then raise exception 'TENDERED_TOO_LOW'; end if;
  update public.orders set subtotal = v_subtotal, discount = v_disc, total = v_total, tendered = v_tendered,
         change_due = case when v_tendered is not null then v_tendered - v_total end where id = v_order;

  return (select jsonb_build_object('order_id', o.id, 'token', v_token, 'order_number', o.order_number, 'subtotal', o.subtotal, 'discount', o.discount,
            'total', o.total, 'vat_amount', o.vat_amount, 'tendered', o.tendered, 'change_due', o.change_due, 'created_at', o.created_at, 'status', o.status)
          from public.orders o where o.id = v_order);
end $$;

-- collect payment at the POS for an existing order (table / pickup / car orders marked "cash")
create or replace function public.pos_collect_order(p_order uuid, p_method text, p_tendered numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; v_shift uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if p_method not in ('cash','card') then raise exception 'BAD_PAYMENT_METHOD'; end if;
  if o.payment_status = 'paid' then raise exception 'ALREADY_PAID'; end if;
  if o.status in ('awaiting_payment','cancelled') then raise exception 'ORDER_NOT_PAYABLE'; end if;
  select id into v_shift from public.pos_shifts where restaurant_id = o.restaurant_id and closed_at is null;
  if v_shift is null then raise exception 'NO_OPEN_SHIFT'; end if;
  if p_tendered is not null and p_tendered < o.total then raise exception 'TENDERED_TOO_LOW'; end if;
  update public.orders set payment_status = 'paid', payment_method = p_method, payment_provider = coalesce(payment_provider, 'pos'), paid_at = now(),
         shift_id = v_shift, cashier_id = auth.uid(), tendered = case when p_method = 'cash' then p_tendered end,
         change_due = case when p_method = 'cash' and p_tendered is not null then p_tendered - o.total end
   where id = o.id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.pos_shift_summary(uuid), public.pos_open_shift(uuid, numeric), public.pos_current_shift(uuid),
  public.pos_close_shift(uuid, numeric, text), public.pos_create_order(uuid, jsonb, jsonb), public.pos_collect_order(uuid, text, numeric) from public, anon;
grant execute on function public.pos_shift_summary(uuid), public.pos_open_shift(uuid, numeric), public.pos_current_shift(uuid),
  public.pos_close_shift(uuid, numeric, text), public.pos_create_order(uuid, jsonb, jsonb), public.pos_collect_order(uuid, text, numeric) to authenticated;
