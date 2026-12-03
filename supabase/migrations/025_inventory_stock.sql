-- ===== Inventory (service 'inventory'): stock per menu item =====
alter table public.menu_items
  add column track_stock boolean not null default false,
  add column stock_qty numeric(10,2) not null default 0,
  add column low_stock numeric(10,2) not null default 5 check (low_stock >= 0),
  add column auto_off boolean not null default false; -- true when the system hid the item because it ran out

create table public.inventory_moves (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  delta numeric(10,2) not null,
  balance numeric(10,2) not null,
  reason text not null check (reason in ('sale','cancel','void','receive','waste','count')),
  order_id uuid references public.orders(id) on delete set null,
  note text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.inventory_moves(restaurant_id, created_at desc);
create index on public.inventory_moves(menu_item_id, created_at desc);
alter table public.inventory_moves enable row level security;
create policy "members read moves" on public.inventory_moves for select to authenticated using (public.is_member(restaurant_id));
revoke insert, update, delete on public.inventory_moves from anon, authenticated;

-- move stock and keep availability in step (internal)
create or replace function public.inv_move(p_item uuid, p_delta numeric, p_reason text, p_order uuid, p_note text default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare m public.menu_items; v_bal numeric;
begin
  select * into m from public.menu_items where id = p_item for update;
  if not found or not m.track_stock then return null; end if;
  v_bal := case when p_reason = 'count' then greatest(p_delta, 0) else m.stock_qty + p_delta end;
  update public.menu_items set stock_qty = v_bal,
    is_available = case when v_bal <= 0 then false when m.auto_off and v_bal > 0 then true else is_available end,
    auto_off = case when v_bal <= 0 and m.is_available then true when v_bal > 0 then false else auto_off end
   where id = m.id;
  insert into public.inventory_moves(restaurant_id, menu_item_id, delta, balance, reason, order_id, note)
  values (m.restaurant_id, m.id, case when p_reason = 'count' then v_bal - m.stock_qty else p_delta end, v_bal, p_reason, p_order, left(p_note, 200));
  return v_bal;
end $$;
revoke execute on function public.inv_move(uuid, numeric, text, uuid, text) from public, anon, authenticated;

-- sales take stock when the line is created; not enough stock stops the order
create or replace function public.tg_order_items_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare m public.menu_items; v_rest uuid;
begin
  if new.menu_item_id is null then return new; end if;
  select * into m from public.menu_items where id = new.menu_item_id;
  if not found or not m.track_stock or not public.service_active(m.restaurant_id, 'inventory') then return new; end if;
  if tg_op = 'INSERT' and not new.voided then
    if m.stock_qty < new.qty then raise exception 'OUT_OF_STOCK:%', m.name_en; end if;
    perform public.inv_move(m.id, -new.qty, 'sale', new.order_id);
  elsif tg_op = 'UPDATE' then
    if new.voided and not old.voided then perform public.inv_move(m.id, old.qty, 'void', new.order_id);
    elsif not new.voided and new.qty <> old.qty then
      if new.qty > old.qty and m.stock_qty < new.qty - old.qty then raise exception 'OUT_OF_STOCK:%', m.name_en; end if;
      perform public.inv_move(m.id, old.qty - new.qty, case when new.qty > old.qty then 'sale' else 'void' end, new.order_id);
    end if;
  end if;
  return new;
end $$;
create trigger order_items_stock after insert or update of qty, voided on public.order_items for each row execute function public.tg_order_items_stock();

create or replace function public.tg_orders_stock_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
declare i record;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    for i in select oi.menu_item_id, oi.qty from public.order_items oi join public.menu_items m on m.id = oi.menu_item_id
              where oi.order_id = new.id and not oi.voided and m.track_stock loop
      if exists (select 1 from public.inventory_moves where order_id = new.id and menu_item_id = i.menu_item_id and reason = 'sale') then
        perform public.inv_move(i.menu_item_id, i.qty, 'cancel', new.id);
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger orders_stock_cancel after update of status on public.orders for each row execute function public.tg_orders_stock_cancel();
revoke execute on function public.tg_order_items_stock(), public.tg_orders_stock_cancel() from public, anon, authenticated;

-- owners: receive / waste / count, and switch tracking on per item
create or replace function public.inventory_adjust(p_item uuid, p_kind text, p_qty numeric, p_note text default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare m public.menu_items;
begin
  select * into m from public.menu_items where id = p_item;
  if not found or not public.is_member(m.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if not public.service_active(m.restaurant_id, 'inventory') then raise exception 'SERVICE_INACTIVE'; end if;
  if p_kind not in ('receive','waste','count') or p_qty is null or p_qty < 0 or p_qty > 100000 then raise exception 'BAD_QTY'; end if;
  if not m.track_stock then update public.menu_items set track_stock = true where id = m.id; end if;
  return public.inv_move(m.id, case p_kind when 'receive' then p_qty when 'waste' then -p_qty else p_qty end, p_kind, null, p_note);
end $$;

create or replace function public.inventory_settings(p_item uuid, p_track boolean, p_low numeric)
returns void language plpgsql security definer set search_path = public as $$
declare m public.menu_items;
begin
  select * into m from public.menu_items where id = p_item;
  if not found or not public.is_owner(m.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  update public.menu_items set track_stock = coalesce(p_track, track_stock), low_stock = greatest(coalesce(p_low, low_stock), 0),
    auto_off = case when coalesce(p_track, track_stock) then auto_off else false end,
    is_available = case when not coalesce(p_track, track_stock) and auto_off then true else is_available end
   where id = m.id;
end $$;
revoke execute on function public.inventory_adjust(uuid, text, numeric, text), public.inventory_settings(uuid, boolean, numeric) from public, anon;
grant execute on function public.inventory_adjust(uuid, text, numeric, text), public.inventory_settings(uuid, boolean, numeric) to authenticated;
