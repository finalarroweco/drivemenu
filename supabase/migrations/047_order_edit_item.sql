-- Remove an item (or lower its quantity) from a car / pickup order before it is handed over.
-- Owner or cashier accounts only; with staff PINs on, a manager approves. Every edit is logged.
create or replace function public.order_edit_item(p_item uuid, p_qty integer, p_reason text default null, p_auth jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.order_items; o public.orders; v_op public.pos_staff; v_ap uuid; v_role text; v_old int; v_amt numeric;
begin
  select * into i from public.order_items where id = p_item for update;
  if not found or i.voided then raise exception 'NOT_FOUND'; end if;
  select * into o from public.orders where id = i.order_id for update;
  select role into v_role from public.restaurant_members where restaurant_id = o.restaurant_id and user_id = auth.uid();
  if v_role is null or v_role not in ('owner', 'cashier') then raise exception 'NOT_ALLOWED'; end if;
  if o.check_open then raise exception 'BAD_TRANSITION'; end if;
  if o.status not in ('pending', 'preparing', 'ready') then raise exception 'BAD_TRANSITION'; end if;
  if o.payment_status = 'paid' then raise exception 'ORDER_PAID'; end if;
  if p_qty is null or p_qty < 0 or p_qty >= i.qty then raise exception 'BAD_QTY'; end if;
  if p_qty = 0 and not exists (select 1 from public.order_items where order_id = o.id and id <> i.id and not voided) then raise exception 'LAST_ITEM'; end if;
  begin v_op := public.pos_operator(o.restaurant_id, p_auth); exception when others then v_op := null; end;
  v_ap := public.pos_approval(o.restaurant_id, p_auth, v_op);   -- null when PINs are off; a manager when on
  v_old := i.qty; v_amt := i.unit_price * (v_old - p_qty);
  if p_qty = 0 then update public.order_items set voided = true where id = i.id;
  else update public.order_items set qty = p_qty, line_total = unit_price * p_qty where id = i.id; end if;
  perform public.check_recalc(o.id);
  perform public.audit(o.restaurant_id, v_op.id, v_ap, 'edit_item', o.id, v_amt,
    jsonb_build_object('item', coalesce(i.name_ar, i.name_en), 'from', v_old, 'to', p_qty, 'number', o.order_number,
                       'reason', left(p_reason, 200), 'user', auth.uid(), 'role', v_role));
  return (select jsonb_build_object('subtotal', subtotal, 'total', total) from public.orders where id = o.id);
end $$;
revoke all on function public.order_edit_item(uuid, integer, text, jsonb) from public, anon;
grant execute on function public.order_edit_item(uuid, integer, text, jsonb) to authenticated;
