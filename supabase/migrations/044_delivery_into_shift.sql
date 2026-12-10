-- A drive-thru/online order joins the open shift when it is delivered (and paid on delivery),
-- even if it was placed before the shift opened. POS sales are told apart by payment_provider = 'pos'.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.staff_update_order(uuid,text,integer,text,jsonb)'::regprocedure);
  if position('shift_id = coalesce(shift_id' in d) = 0 then
    d := replace(d,
      'update public.orders set status = ''completed'', completed_at = now(),',
      'update public.orders set status = ''completed'', completed_at = now(),
      shift_id = coalesce(shift_id, (select id from public.pos_shifts where restaurant_id = o.restaurant_id and closed_at is null limit 1)),');
    execute d;
  end if;
  d := pg_get_functiondef('public._shift_numbers(uuid)'::regprocedure);
  d := replace(d, 'coalesce(x.shift_id = s.id, false) as is_pos', 'coalesce(x.payment_provider = ''pos'', false) as is_pos');
  execute d;
end $$;
