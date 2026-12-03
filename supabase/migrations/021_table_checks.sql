-- Open checks (bills) for tables: items sent to the kitchen in rounds, paid at the end
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('awaiting_payment','open','pending','preparing','ready','completed','cancelled'));
alter table public.orders add column check_open boolean not null default false, add column guests int, add column check_name text;
create index orders_open_checks on public.orders(restaurant_id) where check_open;
alter table public.order_items add column round int not null default 1, add column sent_at timestamptz, add column served_at timestamptz,
  add column voided boolean not null default false, add column added_by uuid;

create or replace function public.check_recalc(p_order uuid)
returns void language sql security definer set search_path = public as $$
  update public.orders o set subtotal = x.s, total = greatest(x.s - o.discount, 0)
    from (select coalesce(sum(line_total) filter (where not voided), 0) s from public.order_items where order_id = p_order) x
   where o.id = p_order;
$$;

-- build one order_items row set from a cart (shared by staff + customer paths); returns number of lines
create or replace function public.check_insert_items(p_order uuid, p_restaurant uuid, p_items jsonb, p_sent boolean, p_round int)
returns int language plpgsql security definer set search_path = public as $$
declare v_item jsonb; m public.menu_items; v_qty int; g jsonb; ch jsonb; v_sel jsonb; v_extra numeric(10,3); v_snap jsonb; v_cid text; n int := 0;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'EMPTY_CART'; end if;
  if jsonb_array_length(p_items) > 60 then raise exception 'CART_TOO_LARGE'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'BAD_QTY'; end if;
    select * into m from public.menu_items where id = (v_item->>'id')::uuid and restaurant_id = p_restaurant;
    if not found then raise exception 'ITEM_NOT_FOUND'; end if;
    if not m.is_available then raise exception 'ITEM_UNAVAILABLE:%', m.name_en; end if;
    v_extra := 0; v_snap := '[]'::jsonb;
    for g in select * from jsonb_array_elements(coalesce(m.options, '[]'::jsonb)) loop
      v_sel := coalesce(v_item->'options'->(g->>'id'), '[]'::jsonb);
      if jsonb_typeof(v_sel) <> 'array' then raise exception 'BAD_OPTIONS'; end if;
      if coalesce((g->>'required')::boolean, false) and jsonb_array_length(v_sel) = 0 then raise exception 'OPTION_REQUIRED:%', g->>'name_en'; end if;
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
    insert into public.order_items(order_id, menu_item_id, name_ar, name_en, unit_price, qty, line_total, prep_minutes, options, note, round, sent_at, added_by)
    values (p_order, m.id, m.name_ar, m.name_en, m.price + v_extra, v_qty, (m.price + v_extra) * v_qty, m.prep_minutes, v_snap,
            left(nullif(trim(v_item->>'note'), ''), 140), p_round, case when p_sent then now() end, auth.uid());
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.check_open(p_restaurant uuid, p_table uuid, p_label text default null, p_name text default null, p_guests int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.restaurants; t public.restaurant_tables; v_number int; v uuid;
begin
  select * into r from public.restaurants where id = p_restaurant;
  if not found or not public.is_member(r.id) then raise exception 'NOT_ALLOWED'; end if;
  if not (public.service_active(r.id, 'pos') or public.service_active(r.id, 'tables')) then raise exception 'SERVICE_INACTIVE'; end if;
  if p_table is not null then
    select * into t from public.restaurant_tables where id = p_table and restaurant_id = r.id;
    if not found then raise exception 'TABLE_NOT_FOUND'; end if;
  end if;
  if t.id is null and coalesce(trim(p_label), '') = '' and coalesce(trim(p_name), '') = '' then raise exception 'TABLE_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtext(r.id::text));
  select coalesce(max(order_number), 0) + 1 into v_number from public.orders
   where restaurant_id = r.id and (created_at at time zone r.timezone)::date = (now() at time zone r.timezone)::date;
  insert into public.orders(restaurant_id, order_number, order_type, table_id, table_label, check_name, guests, subtotal, total, currency,
                            status, payment_status, check_open, cashier_id)
  values (r.id, v_number, 'table', t.id, coalesce(t.label, left(nullif(trim(p_label),''), 20)), left(nullif(trim(p_name),''), 40),
          case when p_guests between 1 and 99 then p_guests end, 0, 0, r.currency, 'open', 'unpaid', true, auth.uid())
  returning id into v;
  return v;
end $$;

create or replace function public.check_add_items(p_order uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders; v_round int;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  select coalesce(max(round), 0) + 1 into v_round from public.order_items where order_id = o.id and sent_at is not null;
  perform public.check_insert_items(o.id, o.restaurant_id, p_items, false, v_round);
  perform public.check_recalc(o.id);
end $$;

create or replace function public.check_update_item(p_item uuid, p_qty int)
returns void language plpgsql security definer set search_path = public as $$
declare i public.order_items; o public.orders;
begin
  select * into i from public.order_items where id = p_item for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into o from public.orders where id = i.order_id for update;
  if not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  if i.sent_at is not null then
    -- already in the kitchen: only an owner can void it
    if p_qty > 0 then raise exception 'ITEM_ALREADY_SENT'; end if;
    if not public.is_owner(o.restaurant_id) then raise exception 'OWNER_ONLY'; end if;
    update public.order_items set voided = true where id = i.id;
  elsif p_qty <= 0 then
    delete from public.order_items where id = i.id;
  else
    update public.order_items set qty = least(p_qty, 50), line_total = unit_price * least(p_qty, 50) where id = i.id;
  end if;
  perform public.check_recalc(o.id);
end $$;

create or replace function public.check_send(p_order uuid)
returns int language plpgsql security definer set search_path = public as $$
declare o public.orders; r public.restaurants; n int; v_round int; v_min int;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  select * into r from public.restaurants where id = o.restaurant_id;
  select coalesce(max(round), 0) + 1 into v_round from public.order_items where order_id = o.id and sent_at is not null;
  update public.order_items set sent_at = now(), round = v_round where order_id = o.id and sent_at is null and not voided;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'NOTHING_TO_SEND'; end if;
  select greatest(r.base_prep_minutes, coalesce(max(prep_minutes), 0)) into v_min from public.order_items where order_id = o.id and round = v_round;
  update public.orders set status = case when status in ('preparing') then 'preparing' else 'pending' end,
         estimated_minutes = v_min, estimated_ready_at = now() + make_interval(mins => v_min), ready_at = null
   where id = o.id;
  return n;
end $$;

create or replace function public.check_pay(p_order uuid, p_method text, p_tendered numeric default null, p_discount numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; v_shift uuid; v_disc numeric(10,3);
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  if p_method not in ('cash','card') then raise exception 'BAD_PAYMENT_METHOD'; end if;
  if not exists (select 1 from public.order_items where order_id = o.id and not voided) then raise exception 'EMPTY_CART'; end if;
  select id into v_shift from public.pos_shifts where restaurant_id = o.restaurant_id and closed_at is null;
  if v_shift is null and public.service_active(o.restaurant_id, 'pos') then raise exception 'NO_OPEN_SHIFT'; end if;
  perform public.check_recalc(o.id);
  select * into o from public.orders where id = p_order;
  v_disc := least(greatest(coalesce(p_discount, 0), 0), o.subtotal);
  if p_tendered is not null and p_tendered < o.subtotal - v_disc then raise exception 'TENDERED_TOO_LOW'; end if;
  update public.order_items set sent_at = coalesce(sent_at, now()), served_at = coalesce(served_at, now()) where order_id = o.id;
  update public.orders set discount = v_disc, total = subtotal - v_disc, check_open = false, status = 'completed', completed_at = now(),
         ready_at = coalesce(ready_at, now()), payment_status = 'paid', payment_method = p_method, payment_provider = coalesce(payment_provider, 'pos'),
         paid_at = now(), shift_id = v_shift, cashier_id = auth.uid(),
         tendered = case when p_method = 'cash' then p_tendered end,
         change_due = case when p_method = 'cash' and p_tendered is not null then p_tendered - (subtotal - v_disc) end
   where id = o.id;
  return (select jsonb_build_object('order_id', id, 'order_number', order_number, 'subtotal', subtotal, 'discount', discount, 'total', total,
            'vat_amount', vat_amount, 'tendered', tendered, 'change_due', change_due, 'created_at', created_at, 'table_label', table_label)
          from public.orders where id = o.id);
end $$;

-- staff board: "served" on a check returns it to open instead of closing it
create or replace function public.staff_update_order(p_order uuid, p_action text, p_minutes integer default null, p_reason text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if p_minutes is not null and (p_minutes < 1 or p_minutes > 10080) then raise exception 'BAD_MINUTES'; end if;
  if p_action = 'accept' and o.status = 'pending' then
    update public.orders set status = 'preparing', accepted_at = coalesce(accepted_at, now()),
      estimated_minutes = coalesce(p_minutes, estimated_minutes),
      estimated_ready_at = case when p_minutes is not null then now() + make_interval(mins => p_minutes) else estimated_ready_at end
    where id = o.id;
  elsif p_action = 'set_time' and o.status in ('pending','preparing') and p_minutes is not null then
    update public.orders set estimated_minutes = p_minutes, estimated_ready_at = now() + make_interval(mins => p_minutes) where id = o.id;
  elsif p_action = 'ready' and o.status in ('pending','preparing') then
    update public.orders set status = 'ready', ready_at = now(), accepted_at = coalesce(accepted_at, now()) where id = o.id;
  elsif p_action = 'complete' and o.check_open and o.status in ('ready','preparing','pending') then
    update public.order_items set served_at = coalesce(served_at, now()) where order_id = o.id and sent_at is not null;
    update public.orders set status = 'open', ready_at = coalesce(ready_at, now()) where id = o.id;
  elsif p_action = 'complete' and o.status in ('ready','preparing','pending') then
    update public.orders set status = 'completed', completed_at = now(), ready_at = coalesce(ready_at, now()),
      payment_status = case when payment_method = 'cash' then 'paid' else payment_status end,
      paid_at = case when payment_method = 'cash' then now() else paid_at end
    where id = o.id;
  elsif p_action = 'cancel' and o.status in ('awaiting_payment','open','pending','preparing','ready') then
    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = left(p_reason, 200), check_open = false,
      payment_status = case when payment_status = 'paid' then 'refund_pending' else payment_status end
    where id = o.id;
  else
    raise exception 'BAD_TRANSITION';
  end if;
end $$;

revoke execute on function public.check_recalc(uuid), public.check_insert_items(uuid, uuid, jsonb, boolean, int) from public, anon, authenticated;
revoke execute on function public.check_open(uuid, uuid, text, text, int), public.check_add_items(uuid, jsonb), public.check_update_item(uuid, int),
  public.check_send(uuid), public.check_pay(uuid, text, numeric, numeric) from public, anon;
grant execute on function public.check_open(uuid, uuid, text, text, int), public.check_add_items(uuid, jsonb), public.check_update_item(uuid, int),
  public.check_send(uuid), public.check_pay(uuid, text, numeric, numeric) to authenticated;
