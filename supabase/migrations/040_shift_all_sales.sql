-- Shift close report: count every order made during the shift (drive-thru, online, pickup),
-- not only the POS sales tied to the shift. Unpaid orders that are not cancelled are listed apart.
create or replace function public.pos_shift_summary(p_shift uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare s public.pos_shifts; v jsonb;
begin
  select * into s from public.pos_shifts where id = p_shift;
  if not found or not public.is_member(s.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  with o as (
    select x.*, coalesce(x.shift_id = s.id, false) as is_pos
    from public.orders x
    where x.restaurant_id = s.restaurant_id
      and (x.shift_id = s.id
           or (x.shift_id is null and x.created_at >= s.opened_at and x.created_at < coalesce(s.closed_at, now())))
      and x.status <> 'awaiting_payment'
  ), sold as (
    -- POS rows count as before; other orders count once they are paid
    select * from o where status <> 'cancelled' and (is_pos or payment_status = 'paid')
  )
  select jsonb_build_object(
    'id', s.id, 'opened_at', s.opened_at, 'closed_at', s.closed_at, 'opening_cash', s.opening_cash,
    'closing_cash', s.closing_cash, 'note', s.note,
    'opened_by', (select email from auth.users where id = s.opened_by),
    'orders', (select count(*) from sold),
    'cancelled', (select count(*) from o where status = 'cancelled'),
    'cash_sales', (select coalesce(sum(total), 0) from sold where payment_method = 'cash'),
    'card_sales', (select coalesce(sum(total), 0) from sold where payment_method = 'card'),
    'total_sales', (select coalesce(sum(total), 0) from sold),
    'vat', (select coalesce(sum(vat_amount), 0) from sold),
    'discounts', (select coalesce(sum(discount), 0) from sold),
    'expected_cash', s.opening_cash + (select coalesce(sum(total), 0) from sold where payment_method = 'cash'),
    'pos_orders', (select count(*) from sold where is_pos),
    'pos_sales', (select coalesce(sum(total), 0) from sold where is_pos),
    'online_orders', (select count(*) from sold where not is_pos),
    'online_sales', (select coalesce(sum(total), 0) from sold where not is_pos),
    'unpaid_orders', (select count(*) from o where status <> 'cancelled' and not is_pos and payment_status <> 'paid'),
    'unpaid_total', (select coalesce(sum(total), 0) from o where status <> 'cancelled' and not is_pos and payment_status <> 'paid'),
    'by_type', coalesce((select jsonb_object_agg(order_type, n) from (select order_type, count(*) n from sold group by 1) z), '{}'::jsonb)
  ) into v;
  return v;
end $function$;
