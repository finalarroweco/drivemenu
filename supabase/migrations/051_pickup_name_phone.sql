-- Pickup orders: customer name and phone are required (server-side check).
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.place_order(text,jsonb,jsonb)'::regprocedure) into d;
  if position('PICKUP_NAME_REQUIRED' in d) = 0 then
    d := replace(d,
      $a$if v_type = 'car' and coalesce(trim(p_customer->>'car_plate'), '') = '' then raise exception 'CAR_PLATE_REQUIRED'; end if;$a$,
      $a$if v_type = 'car' and coalesce(trim(p_customer->>'car_plate'), '') = '' then raise exception 'CAR_PLATE_REQUIRED'; end if;
  if v_type = 'pickup' and coalesce(trim(p_customer->>'name'), '') = '' then raise exception 'PICKUP_NAME_REQUIRED'; end if;
  if v_type = 'pickup' and length(regexp_replace(coalesce(p_customer->>'phone', ''), '\D', '', 'g')) < 7 then raise exception 'PHONE_REQUIRED'; end if;$a$);
    if position('PICKUP_NAME_REQUIRED' in d) = 0 then raise exception 'patch anchor not found'; end if;
    execute d;
  end if;
end $mig$;
