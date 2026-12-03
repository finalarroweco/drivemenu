-- POS offline: sales made without internet are replayed later with a client reference, so a retry never creates a second order
alter table public.orders add column client_ref text check (client_ref is null or length(client_ref) <= 64);
create unique index orders_client_ref on public.orders(restaurant_id, client_ref) where client_ref is not null;

do $$ declare d text; begin
  d := pg_get_functiondef('public.pos_create_order(uuid,jsonb,jsonb)'::regprocedure);
  -- 1) idempotency: same client_ref returns the order that already exists
  d := replace(d, $x$  select id into v_shift from public.pos_shifts where restaurant_id = r.id and closed_at is null;$x$,
$x$  if coalesce(p_meta->>'client_ref', '') <> '' then
    select id, access_token into v_order, v_token from public.orders where restaurant_id = r.id and client_ref = p_meta->>'client_ref';
    if v_order is not null then
      return (select jsonb_build_object('order_id', o.id, 'token', o.access_token, 'order_number', o.order_number, 'subtotal', o.subtotal, 'discount', o.discount,
                'total', o.total, 'vat_amount', o.vat_amount, 'tendered', o.tendered, 'change_due', o.change_due, 'created_at', o.created_at, 'status', o.status, 'replayed', true)
              from public.orders o where o.id = v_order);
    end if;
  end if;
  -- a sale that already happened offline must go through even if stock says otherwise
  if coalesce((p_meta->>'offline')::boolean, false) then perform set_config('dm.allow_negative_stock', 'on', true); end if;
  select id into v_shift from public.pos_shifts where restaurant_id = r.id and closed_at is null;$x$);
  -- 2) store the reference on the new order
  d := replace(d, $x$shift_id, cashier_id, estimated_minutes)$x$, $x$shift_id, cashier_id, estimated_minutes, client_ref)$x$);
  d := replace(d, $x$v_shift, auth.uid(), case when v_kitchen then r.base_prep_minutes end)$x$, $x$v_shift, auth.uid(), case when v_kitchen then r.base_prep_minutes end, nullif(left(p_meta->>'client_ref', 64), ''))$x$);
  if position('client_ref)' in d) = 0 or position('dm.allow_negative_stock' in d) = 0 then raise exception 'pos_create_order patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.tg_order_items_stock()'::regprocedure);
  d := replace(d, $x$if m.stock_qty < new.qty then raise exception$x$, $x$if m.stock_qty < new.qty and coalesce(current_setting('dm.allow_negative_stock', true), '') <> 'on' then raise exception$x$);
  execute d;
end $$;
