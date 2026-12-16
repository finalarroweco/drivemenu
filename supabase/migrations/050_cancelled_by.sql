-- Record which account cancelled an order, and log every cancellation (with that account) in audit_log.
alter table public.orders add column if not exists cancelled_by uuid;

create or replace function public.tg_orders_cancelled_by()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    new.cancelled_by := coalesce(new.cancelled_by, auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists orders_cancelled_by on public.orders;
create trigger orders_cancelled_by before update of status on public.orders
  for each row execute function public.tg_orders_cancelled_by();

create or replace function public.tg_orders_cancel_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_role text; v_email text;
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    select role into v_role from public.restaurant_members where restaurant_id = new.restaurant_id and user_id = new.cancelled_by;
    select email into v_email from auth.users where id = new.cancelled_by;
    if exists (select 1 from public.audit_log where order_id = new.id and action = 'cancel' and created_at = now()) then
      update public.audit_log set detail = coalesce(detail, '{}'::jsonb) || jsonb_build_object('user', new.cancelled_by, 'email', v_email, 'role', v_role)
       where order_id = new.id and action = 'cancel' and created_at = now();
    else
      insert into public.audit_log(restaurant_id, action, order_id, amount, detail)
      values (new.restaurant_id, 'cancel', new.id, new.total,
              jsonb_build_object('reason', new.cancel_reason, 'number', new.order_number, 'user', new.cancelled_by, 'email', v_email, 'role', v_role));
    end if;
  end if;
  return null;
end $$;
drop trigger if exists orders_cancel_audit on public.orders;
create trigger orders_cancel_audit after update of status on public.orders
  for each row execute function public.tg_orders_cancel_audit();
