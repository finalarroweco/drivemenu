-- Cancelling (refunding) a PAID order: only an owner, or a manager approval where staff PINs are on.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.staff_update_order(uuid,text,integer,text,jsonb)'::regprocedure);
  if position('OWNER_REQUIRED' in d) = 0 then
    d := replace(d,
      'update public.orders set status = ''cancelled'', cancelled_at = now()',
      'if o.payment_status = ''paid'' and not public.is_owner(o.restaurant_id)
       and not coalesce((select pos_pin_required from public.restaurants where id = o.restaurant_id), false) then
      raise exception ''OWNER_REQUIRED'';
    end if;
    update public.orders set status = ''cancelled'', cancelled_at = now()');
    execute d;
  end if;
end $$;
