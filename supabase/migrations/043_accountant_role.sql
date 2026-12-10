-- New member role "accountant": sees sales and reports (read-only), nothing else of the owner's.
alter table public.restaurant_members drop constraint restaurant_members_role_check;
alter table public.restaurant_members add constraint restaurant_members_role_check check (role in ('owner','cashier','accountant'));

create or replace function public.can_view_sales(p_restaurant uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $$ select exists (select 1 from public.restaurant_members where restaurant_id = p_restaurant and user_id = auth.uid() and role in ('owner','accountant')); $$;

do $$
declare d text;
begin
  -- reports
  d := pg_get_functiondef('public.owner_report'::regproc);
  d := replace(d, 'if not public.is_owner(p_restaurant) and not public.is_platform_admin()', 'if not public.can_view_sales(p_restaurant) and not public.is_platform_admin()');
  execute d;
  d := pg_get_functiondef('public.owner_report_rows'::regproc);
  d := replace(d, 'if not public.is_owner(p_restaurant) and not public.is_platform_admin()', 'if not public.can_view_sales(p_restaurant) and not public.is_platform_admin()');
  execute d;
  -- shift numbers
  d := pg_get_functiondef('public.pos_shift_summary(uuid)'::regprocedure);
  d := replace(d, 'if not public.is_owner(s.restaurant_id) then', 'if not public.can_view_sales(s.restaurant_id) then');
  execute d;
  -- owners can add accountants
  d := pg_get_functiondef('public.add_member'::regproc);
  d := replace(d, 'if p_role not in (''owner'',''cashier'')', 'if p_role not in (''owner'',''cashier'',''accountant'')');
  execute d;
end $$;
