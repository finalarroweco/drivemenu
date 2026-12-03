-- Changes made on the test database by hand while building table ordering, saved here so every database matches:
--  * place_order: a table order joins the table's open check (or opens one), goes straight to the kitchen and is paid at the end
--  * get_order: returns check_open and table_id, and leaves out voided lines
--  * admin_overview: lists each restaurant's services
do $$
declare d text; a text;
begin
  -- place_order
  d := pg_get_functiondef('public.place_order(text,jsonb,jsonb)'::regprocedure);
  if position('join the table''s open check' in d) = 0 then
    a := $x$  if v_type <> 'table' and coalesce(p_customer->>'scheduled_for', '') <> '' then$x$;
    if position(a in d) = 0 then raise exception 'place_order anchor missing'; end if;
    d := replace(d, a, $x$  -- table orders join the table's open check (or open a new one); they go straight to the kitchen and are paid at the end
  if v_type = 'table' then
    perform pg_advisory_xact_lock(hashtext(r.id::text));
    select id, access_token, order_number into v_order, v_token, v_number from public.orders
     where restaurant_id = r.id and table_id = v_table.id and check_open order by created_at desc limit 1;
    if v_order is null then
      select coalesce(max(order_number), 0) + 1 into v_number from public.orders
       where restaurant_id = r.id and (created_at at time zone r.timezone)::date = (now() at time zone r.timezone)::date;
      insert into public.orders(restaurant_id, order_number, order_type, table_id, table_label, customer_name, customer_phone, notes,
                                subtotal, total, currency, status, payment_status, check_open)
      values (r.id, v_number, 'table', v_table.id, v_table.label, left(nullif(trim(p_customer->>'name'),''), 60),
              left(nullif(trim(p_customer->>'phone'),''), 20), left(nullif(trim(p_customer->>'notes'),''), 300),
              0, 0, r.currency, 'pending', 'unpaid', true)
      returning id, access_token into v_order, v_token;
    end if;
    perform public.check_insert_items(v_order, r.id, p_items, true,
      (select coalesce(max(round), 0) + 1 from public.order_items where order_id = v_order and sent_at is not null));
    perform public.check_recalc(v_order);
    update public.orders set status = case when status = 'preparing' then 'preparing' else 'pending' end, ready_at = null,
           notes = coalesce(notes, left(nullif(trim(p_customer->>'notes'),''), 300)),
           estimated_minutes = public.estimate_minutes(r.id, v_order), estimated_ready_at = now() + make_interval(mins => public.estimate_minutes(r.id, v_order))
     where id = v_order;
    return (select jsonb_build_object('order_id', o.id, 'token', o.access_token, 'order_number', o.order_number, 'order_type', 'table',
              'table_label', o.table_label, 'check', true, 'subtotal', o.subtotal, 'discount', 0, 'total', o.total, 'currency', o.currency,
              'estimated_minutes', o.estimated_minutes) from public.orders o where o.id = v_order);
  end if;

$x$ || a);
    execute d;
  end if;

  -- get_order
  d := pg_get_functiondef('public.get_order(uuid,uuid)'::regprocedure);
  if position('''check_open''' in d) = 0 then
    a := $x$'table_label', o.table_label,$x$;
    if position(a in d) = 0 then raise exception 'get_order anchor missing'; end if;
    d := replace(d, a, $x$'table_label', o.table_label, 'check_open', o.check_open, 'table_id', o.table_id,$x$);
    d := replace(d, $x$where i.order_id = o.id), '[]'::jsonb)$x$, $x$where i.order_id = o.id and not i.voided), '[]'::jsonb)$x$);
    if position('not i.voided' in d) = 0 then raise exception 'get_order voided anchor missing'; end if;
    execute d;
  end if;

  -- admin_overview
  d := pg_get_functiondef('public.admin_overview()'::regprocedure);
  if position('''services''' in d) = 0 then
    a := $x$'subscription_until', r.subscription_until, 'created_at', r.created_at,$x$;
    if position(a in d) = 0 then raise exception 'admin_overview anchor missing'; end if;
    d := replace(d, a, $x$'subscription_until', r.subscription_until, 'services', coalesce((select jsonb_agg(jsonb_build_object('service', s.service, 'active', s.active, 'until', s.until)) from restaurant_services s where s.restaurant_id = r.id), '[]'::jsonb), 'created_at', r.created_at,$x$);
    execute d;
  end if;
end $$;
