-- Prices can be entered before VAT (restaurants.vat_inclusive = false): VAT is then added on top of every order.
alter table public.restaurants add column if not exists vat_inclusive boolean not null default true;
grant update (vat_inclusive) on public.restaurants to authenticated;

-- net (subtotal - discount) -> what the customer pays
create or replace function public.vat_gross(p_restaurant uuid, p_net numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select case when r.vat_inclusive or coalesce(r.vat_rate, 0) = 0 then p_net
              else p_net + round(p_net * r.vat_rate / 100, 3) end
  from public.restaurants r where r.id = p_restaurant
$$;
grant execute on function public.vat_gross(uuid, numeric) to authenticated, anon;

create or replace function public.tg_orders_vat()
returns trigger language plpgsql set search_path = public as $$
declare v_rate numeric; v_incl boolean; v_net numeric;
begin
  select vat_rate, vat_inclusive into v_rate, v_incl from public.restaurants where id = new.restaurant_id;
  if coalesce(v_incl, true) or coalesce(v_rate, 0) = 0 then
    new.vat_amount := round(coalesce(new.total,0) * coalesce(v_rate,0) / (100 + coalesce(v_rate,0)), 3);
  else
    v_net := greatest(coalesce(new.subtotal,0) - coalesce(new.discount,0), 0);
    new.vat_amount := round(v_net * v_rate / 100, 3);
    new.total := v_net + new.vat_amount;
  end if;
  return new;
end $$;
drop trigger if exists orders_vat on public.orders;
create trigger orders_vat before insert or update of total, subtotal, discount on public.orders
  for each row execute function public.tg_orders_vat();

-- Functions that worked out the total themselves now ask vat_gross (patched in place).
do $$
declare d text; n int;
begin
  d := pg_get_functiondef('public.pos_create_order(uuid,jsonb,jsonb)'::regprocedure);
  n := (length(d) - length(replace(d, 'v_total := v_subtotal - v_disc;', ''))) / length('v_total := v_subtotal - v_disc;');
  if n <> 1 then raise exception 'pos_create_order anchor %', n; end if;
  execute replace(d, 'v_total := v_subtotal - v_disc;', 'v_total := public.vat_gross(r.id, v_subtotal - v_disc);');

  d := pg_get_functiondef('public.check_pay(uuid,text,numeric,numeric,jsonb)'::regprocedure);
  if position('p_tendered < o.subtotal - v_disc' in d) = 0 or position('p_tendered - (subtotal - v_disc)' in d) = 0 then raise exception 'check_pay anchors'; end if;
  d := replace(d, 'p_tendered < o.subtotal - v_disc', 'p_tendered < public.vat_gross(o.restaurant_id, o.subtotal - v_disc)');
  execute replace(d, 'p_tendered - (subtotal - v_disc)', 'p_tendered - public.vat_gross(restaurant_id, subtotal - v_disc)');

  d := pg_get_functiondef('public.place_order(text,jsonb,jsonb)'::regprocedure);
  if position('''total'', v_subtotal - v_discount' in d) = 0 then raise exception 'place_order anchor'; end if;
  execute replace(d, '''total'', v_subtotal - v_discount', '''total'', public.vat_gross(r.id, v_subtotal - v_discount)');

  d := pg_get_functiondef('public.get_order(uuid,uuid)'::regprocedure);
  if position('''server_now'', now()' in d) = 0 then raise exception 'get_order anchor'; end if;
  execute replace(d, '''server_now'', now()', '''vat_amount'', o.vat_amount, ''vat_excl'', not coalesce((select vat_inclusive from public.restaurants where id = o.restaurant_id), true), ''vat_rate'', (select vat_rate from public.restaurants where id = o.restaurant_id), ''server_now'', now()');
end $$;
