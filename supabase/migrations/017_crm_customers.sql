-- Customers (CRM) built from the restaurant's own orders. A customer is recognised by the last 8 digits of the phone.
-- Owners only. Nothing is copied: the list always reflects the orders as they are.
-- Written to run on databases with or without the table-bill columns (order_items.voided, orders.order_type).

create or replace function public.phone_key(p text) returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 8), '')
$$;
revoke execute on function public.phone_key(text) from anon;

create or replace function public.crm_customers(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  return coalesce((
    select jsonb_agg(c order by c.last_at desc) from (
      select public.phone_key(o.customer_phone) as k,
             (array_agg(o.customer_phone order by o.created_at desc))[1] as phone,
             (array_agg(o.customer_name order by o.created_at desc) filter (where nullif(trim(o.customer_name), '') is not null))[1] as name,
             count(*) as orders, round(sum(o.total), 3) as spent, min(o.created_at) as first_at, max(o.created_at) as last_at,
             (array_agg(o.car_plate order by o.created_at desc) filter (where nullif(trim(o.car_plate), '') is not null))[1] as plate,
             (array_agg(o.car_color order by o.created_at desc) filter (where nullif(trim(o.car_color), '') is not null))[1] as color,
             (array_agg(o.car_make order by o.created_at desc) filter (where nullif(trim(o.car_make), '') is not null))[1] as make
        from public.orders o
       where o.restaurant_id = p_restaurant and o.status not in ('cancelled', 'awaiting_payment')
         and length(coalesce(public.phone_key(o.customer_phone), '')) >= 7
       group by 1 order by max(o.created_at) desc limit 5000) c), '[]'::jsonb);
end $$;

create or replace function public.crm_customer(p_restaurant uuid, p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  return (
    with o as (select * from public.orders where restaurant_id = p_restaurant and status not in ('cancelled', 'awaiting_payment')
                 and public.phone_key(customer_phone) = p_key)
    select jsonb_build_object(
      'orders', (select count(*) from o),
      'spent', (select round(coalesce(sum(total), 0), 3) from o),
      'first_at', (select min(created_at) from o), 'last_at', (select max(created_at) from o),
      'cars', coalesce((select jsonb_agg(x order by x.n desc) from (select car_plate as plate, max(car_color) as color, max(car_make) as make, count(*) as n
                         from o where nullif(trim(car_plate), '') is not null group by car_plate) x), '[]'::jsonb),
      'favorites', coalesce((select jsonb_agg(x order by x.qty desc) from (select i.name_ar, i.name_en, sum(i.qty) as qty, count(distinct i.order_id) as times
                         from public.order_items i join o on o.id = i.order_id where not coalesce((to_jsonb(i)->>'voided')::boolean, false)
                         group by i.name_ar, i.name_en order by sum(i.qty) desc limit 6) x), '[]'::jsonb),
      'recent', coalesce((select jsonb_agg(x order by x.created_at desc) from (select o.id, o.order_number, o.created_at, o.total, o.status,
                         coalesce(to_jsonb(o)->>'order_type', 'car') as order_type, o.payment_method,
                         (select string_agg(i.qty || '× ' || coalesce(i.name_ar, i.name_en), ' · ') from public.order_items i
                           where i.order_id = o.id and not coalesce((to_jsonb(i)->>'voided')::boolean, false)) as items
                         from o order by o.created_at desc limit 25) x), '[]'::jsonb),
      'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from created_at at time zone 'Asia/Muscat')::int as h, count(*) as n from o group by 1) x), '{}'::jsonb)
    ));
end $$;

revoke execute on function public.crm_customers(uuid), public.crm_customer(uuid, text) from public, anon;
grant execute on function public.crm_customers(uuid), public.crm_customer(uuid, text) to authenticated;
