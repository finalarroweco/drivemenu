-- Per-item VAT exemption (e.g. water at a fixed price). Exempt lines are left out of the taxable base.
alter table public.menu_items  add column if not exists vat_exempt boolean not null default false;
alter table public.order_items add column if not exists vat_exempt boolean not null default false;

create or replace function public.tg_order_items_vat_exempt() returns trigger language plpgsql as $$
begin
  if new.menu_item_id is not null then
    select coalesce(m.vat_exempt, false) into new.vat_exempt from public.menu_items m where m.id = new.menu_item_id;
    new.vat_exempt := coalesce(new.vat_exempt, false);
  end if;
  return new;
end $$;
drop trigger if exists tg_order_items_vat_exempt on public.order_items;
create trigger tg_order_items_vat_exempt before insert on public.order_items for each row execute function public.tg_order_items_vat_exempt();

create or replace function public.order_vat_exempt(p_order uuid) returns numeric language sql stable as $$
  select coalesce(sum(line_total) filter (where vat_exempt and not coalesce(voided, false)), 0) from public.order_items where order_id = p_order
$$;

-- Gross amount for an order's net, honouring exempt lines.
create or replace function public.vat_gross_order(p_order uuid, p_net numeric) returns numeric language sql stable as $$
  select case when r.vat_inclusive or coalesce(r.vat_rate, 0) = 0 then p_net
              else p_net + round(greatest(p_net - public.order_vat_exempt(p_order), 0) * r.vat_rate / 100, 3) end
  from public.orders o join public.restaurants r on r.id = o.restaurant_id where o.id = p_order
$$;

create or replace function public.tg_orders_vat() returns trigger language plpgsql as $$
declare v_rate numeric; v_incl boolean; v_net numeric; v_ex numeric;
begin
  select vat_rate, vat_inclusive into v_rate, v_incl from public.restaurants where id = new.restaurant_id;
  v_ex := case when tg_op = 'INSERT' then 0 else public.order_vat_exempt(new.id) end;
  if coalesce(v_incl, true) or coalesce(v_rate, 0) = 0 then
    new.vat_amount := round(greatest(coalesce(new.total,0) - v_ex, 0) * coalesce(v_rate,0) / (100 + coalesce(v_rate,0)), 3);
  else
    v_net := greatest(coalesce(new.subtotal,0) - coalesce(new.discount,0), 0);
    new.vat_amount := round(greatest(v_net - v_ex, 0) * v_rate / 100, 3);
    new.total := v_net + new.vat_amount;
  end if;
  return new;
end $$;

-- Re-run the order VAT when an exempt line is added after the order row (place_order inserts items after the order).
create or replace function public.tg_order_items_touch_vat() returns trigger language plpgsql as $$
begin
  if new.vat_exempt then update public.orders set subtotal = subtotal where id = new.order_id; end if;
  return null;
end $$;
drop trigger if exists tg_order_items_touch_vat on public.order_items;
create trigger tg_order_items_touch_vat after insert on public.order_items for each row execute function public.tg_order_items_touch_vat();

-- Patch functions that computed the gross total from the restaurant alone.
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.place_order(text,jsonb,jsonb)'::regprocedure) into d;
  if position('vat_gross(r.id, v_subtotal - v_discount)' in d) > 0 then
    d := replace(d, $a$'total', public.vat_gross(r.id, v_subtotal - v_discount)$a$, $a$'total', (select total from public.orders where id = v_order)$a$);
    if position('vat_gross(r.id, v_subtotal - v_discount)' in d) > 0 then raise exception 'place_order patch failed'; end if;
    execute d;
  end if;
  for d in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'pos_create_order' and p.pronamespace = 'public'::regnamespace loop
    d := replace(d, 'public.vat_gross(r.id, v_subtotal - v_disc)', 'public.vat_gross_order(v_order, v_subtotal - v_disc)');
    execute d;
  end loop;
  for d in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'check_pay' and p.pronamespace = 'public'::regnamespace loop
    d := replace(d, 'public.vat_gross(o.restaurant_id, o.subtotal - v_disc)', 'public.vat_gross_order(o.id, o.subtotal - v_disc)');
    d := replace(d, 'public.vat_gross(restaurant_id, subtotal - v_disc)', 'public.vat_gross_order(id, subtotal - v_disc)');
    execute d;
  end loop;
end $mig$;
