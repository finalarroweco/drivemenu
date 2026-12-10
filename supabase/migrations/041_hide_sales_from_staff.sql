-- Staff (non-owners) no longer get sales figures from the shift summary.
-- The full numbers move to an internal function that only the database itself calls.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.pos_shift_summary(uuid)'::regprocedure);
  d := replace(d, 'FUNCTION public.pos_shift_summary(', 'FUNCTION public._shift_numbers(');
  d := replace(d, 'if not found or not public.is_member(s.restaurant_id) then raise exception ''NOT_ALLOWED''; end if;', 'if not found then raise exception ''NOT_ALLOWED''; end if;');
  execute d;
end $$;
revoke all on function public._shift_numbers(uuid) from public, anon, authenticated;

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
  v := public._shift_numbers(p_shift);
  if not public.is_owner(s.restaurant_id) then
    v := (v - array['cash_sales','card_sales','total_sales','vat','discounts','expected_cash','pos_sales','online_sales','unpaid_total'])
         || jsonb_build_object('hidden', true);
  end if;
  return v;
end $function$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.pos_close_shift(uuid,numeric,text,jsonb)'::regprocedure);
  d := replace(d, 'v := public.pos_shift_summary(s.id);', 'v := public._shift_numbers(s.id);');
  execute d;
end $$;
