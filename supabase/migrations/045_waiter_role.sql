-- "waiter" role: a screen with only the orders ready to hand over; delivers them as cash or card.
alter table public.restaurant_members drop constraint restaurant_members_role_check;
alter table public.restaurant_members add constraint restaurant_members_role_check check (role in ('owner','cashier','accountant','waiter'));

do $$
declare d text;
begin
  d := pg_get_functiondef('public.add_member'::regproc);
  d := replace(d, 'if p_role not in (''owner'',''cashier'',''accountant'')', 'if p_role not in (''owner'',''cashier'',''accountant'',''waiter'')');
  execute d;
end $$;

-- Hand an order over: unpaid ones are paid now by the method given; the order joins the open shift.
create or replace function public.waiter_deliver(p_order uuid, p_method text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_member(o.restaurant_id) then raise exception 'NOT_ALLOWED'; end if;
  if o.status not in ('pending','preparing','ready') or o.check_open then raise exception 'BAD_TRANSITION'; end if;
  if o.payment_status <> 'paid' and p_method not in ('cash','card') then raise exception 'BAD_PAYMENT_METHOD'; end if;
  update public.orders set status = 'completed', completed_at = now(), ready_at = coalesce(ready_at, now()), accepted_at = coalesce(accepted_at, now()),
    shift_id = coalesce(shift_id, (select id from public.pos_shifts where restaurant_id = o.restaurant_id and closed_at is null limit 1)),
    payment_method = case when o.payment_status = 'paid' then payment_method else p_method end,
    payment_status = 'paid',
    paid_at = case when o.payment_status = 'paid' then paid_at else now() end
  where id = o.id;
end $function$;
grant execute on function public.waiter_deliver(uuid, text) to authenticated;
