create or replace function pg_temp.patch(p_fn regprocedure, p_add_param boolean, p_edits text[]) returns void language plpgsql as $$
declare d text; i int; a text; b text;
begin
  d := pg_get_functiondef(p_fn);
  d := regexp_replace(d, 'declare\s', 'declare v_op public.pos_staff; v_ap uuid; ', 'i');
  if position('v_op public.pos_staff' in d) = 0 then raise exception 'no declare in %', p_fn; end if;
  for i in 1 .. array_length(p_edits, 1) / 2 loop
    a := p_edits[i*2-1]; b := p_edits[i*2];
    if position(a in d) = 0 then raise exception 'anchor % missing in %', a, p_fn; end if;
    d := replace(d, a, b);
  end loop;
  if p_add_param then
    d := regexp_replace(d, '\)\s*\n\s*RETURNS', ', p_auth jsonb DEFAULT NULL::jsonb)' || chr(10) || ' RETURNS');
    execute 'drop function ' || p_fn::text;
  end if;
  execute d;
end $$;

select pg_temp.patch('public.check_open(uuid,uuid,text,text,integer)', true, array[
  $a$returning id into v;$a$, $b$returning id into v;
  v_op := public.pos_operator(r.id, p_auth); update public.orders set staff_id = v_op.id where id = v;$b$]);

select pg_temp.patch('public.check_add_items(uuid,jsonb)', true, array[
  $a$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;$a$, $b$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  v_op := public.pos_operator(o.restaurant_id, p_auth);$b$]);

select pg_temp.patch('public.check_send(uuid)', true, array[
  $a$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;$a$, $b$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  v_op := public.pos_operator(o.restaurant_id, p_auth);$b$]);

select pg_temp.patch('public.check_update_item(uuid,integer)', true, array[
  $a$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;$a$, $b$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  v_op := public.pos_operator(o.restaurant_id, p_auth);$b$,
  $a$if not public.is_owner(o.restaurant_id) then raise exception 'OWNER_ONLY'; end if;$a$,
  $b$if (select pos_pin_required from public.restaurants where id = o.restaurant_id) then
      v_ap := public.pos_approval(o.restaurant_id, p_auth, v_op);
      perform public.audit(o.restaurant_id, v_op.id, v_ap, 'void', o.id, i.line_total, jsonb_build_object('item', coalesce(i.name_ar, i.name_en), 'qty', i.qty));
    elsif not public.is_owner(o.restaurant_id) then raise exception 'OWNER_ONLY'; end if;$b$]);

select pg_temp.patch('public.check_pay(uuid,text,numeric,numeric)', true, array[
  $a$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;$a$, $b$if not o.check_open then raise exception 'CHECK_CLOSED'; end if;
  v_op := public.pos_operator(o.restaurant_id, p_auth);$b$,
  $a$v_disc := least(greatest(coalesce(p_discount, 0), 0), o.subtotal);$a$, $b$v_disc := least(greatest(coalesce(p_discount, 0), 0), o.subtotal);
  if v_disc > 0 then v_ap := public.pos_approval(o.restaurant_id, p_auth, v_op); perform public.audit(o.restaurant_id, v_op.id, v_ap, 'discount', o.id, v_disc); end if;$b$,
  $a$cashier_id = auth.uid(),$a$, $b$cashier_id = auth.uid(), staff_id = coalesce(v_op.id, staff_id),$b$]);

select pg_temp.patch('public.pos_collect_order(uuid,text,numeric)', true, array[
  $a$if p_method not in ('cash','card') then raise exception 'BAD_PAYMENT_METHOD'; end if;$a$, $b$if p_method not in ('cash','card') then raise exception 'BAD_PAYMENT_METHOD'; end if;
  v_op := public.pos_operator(o.restaurant_id, p_auth);$b$,
  $a$cashier_id = auth.uid(),$a$, $b$cashier_id = auth.uid(), staff_id = coalesce(v_op.id, staff_id),$b$]);

select pg_temp.patch('public.pos_open_shift(uuid,numeric)', true, array[
  $a$if not public.service_active(p_restaurant, 'pos') then raise exception 'SERVICE_INACTIVE'; end if;$a$, $b$if not public.service_active(p_restaurant, 'pos') then raise exception 'SERVICE_INACTIVE'; end if;
  v_op := public.pos_operator(p_restaurant, p_auth);$b$,
  $a$returning id into v;$a$, $b$returning id into v;
  perform public.audit(p_restaurant, v_op.id, null, 'shift_open', null, greatest(coalesce(p_opening_cash,0),0));$b$]);

select pg_temp.patch('public.pos_close_shift(uuid,numeric,text)', true, array[
  $a$if s.closed_at is not null then raise exception 'SHIFT_CLOSED'; end if;$a$, $b$if s.closed_at is not null then raise exception 'SHIFT_CLOSED'; end if;
  v_op := public.pos_operator(s.restaurant_id, p_auth); v_ap := public.pos_approval(s.restaurant_id, p_auth, v_op);$b$,
  $a$  return public.pos_shift_summary(s.id);
end$a$, $b$  perform public.audit(s.restaurant_id, v_op.id, v_ap, 'shift_close', null, greatest(coalesce(p_closing_cash,0),0),
    jsonb_build_object('expected', (v->>'expected_cash')::numeric, 'difference', greatest(coalesce(p_closing_cash,0),0) - (v->>'expected_cash')::numeric));
  return public.pos_shift_summary(s.id);
end$b$]);

select pg_temp.patch('public.staff_update_order(uuid,text,integer,text)', true, array[
  $a$elsif p_action = 'cancel' and o.status in ('awaiting_payment','open','pending','preparing','ready') then$a$,
  $b$elsif p_action = 'cancel' and o.status in ('awaiting_payment','open','pending','preparing','ready') then
    if o.status not in ('awaiting_payment','pending') or o.payment_status = 'paid' then
      begin v_op := public.pos_operator(o.restaurant_id, p_auth); exception when others then v_op := null; end;
      v_ap := public.pos_approval(o.restaurant_id, p_auth, v_op);
      if v_ap is not null then perform public.audit(o.restaurant_id, v_op.id, v_ap, 'cancel', o.id, o.total, jsonb_build_object('reason', p_reason, 'number', o.order_number)); end if;
    end if;$b$]);

select pg_temp.patch('public.pos_create_order(uuid,jsonb,jsonb)', false, array[
  $a$if v_shift is null then raise exception 'NO_OPEN_SHIFT'; end if;$a$, $b$if v_shift is null then raise exception 'NO_OPEN_SHIFT'; end if;
  v_op := public.pos_operator(r.id, p_meta->'auth', coalesce((p_meta->>'offline')::boolean, false));$b$,
  $a$v_disc := least(greatest(coalesce((p_meta->>'discount')::numeric, 0), 0), v_subtotal);$a$, $b$v_disc := least(greatest(coalesce((p_meta->>'discount')::numeric, 0), 0), v_subtotal);
  if v_disc > 0 then v_ap := public.pos_approval(r.id, p_meta->'auth', v_op); if v_ap is not null then perform public.audit(r.id, v_op.id, v_ap, 'discount', v_order, v_disc); end if; end if;$b$,
  $a$update public.orders set subtotal = v_subtotal, discount = v_disc, total = v_total,$a$, $b$update public.orders set subtotal = v_subtotal, discount = v_disc, total = v_total, staff_id = v_op.id,$b$]);

revoke execute on function public.check_open(uuid,uuid,text,text,integer,jsonb), public.check_add_items(uuid,jsonb,jsonb), public.check_send(uuid,jsonb),
  public.check_update_item(uuid,integer,jsonb), public.check_pay(uuid,text,numeric,numeric,jsonb), public.pos_collect_order(uuid,text,numeric,jsonb),
  public.pos_open_shift(uuid,numeric,jsonb), public.pos_close_shift(uuid,numeric,text,jsonb), public.staff_update_order(uuid,text,integer,text,jsonb) from public, anon;
grant execute on function public.check_open(uuid,uuid,text,text,integer,jsonb), public.check_add_items(uuid,jsonb,jsonb), public.check_send(uuid,jsonb),
  public.check_update_item(uuid,integer,jsonb), public.check_pay(uuid,text,numeric,numeric,jsonb), public.pos_collect_order(uuid,text,numeric,jsonb),
  public.pos_open_shift(uuid,numeric,jsonb), public.pos_close_shift(uuid,numeric,text,jsonb), public.staff_update_order(uuid,text,integer,text,jsonb) to authenticated;
