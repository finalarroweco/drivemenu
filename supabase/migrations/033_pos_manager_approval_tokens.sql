-- Manager approval goes through its own call (failed PINs are logged and rate-limited), which returns a 2-minute approval token.
create or replace function public.pos_manager_approve(p_restaurant uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.pos_staff; v uuid;
begin
  if not public.is_member(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  if (select count(*) from public.audit_log where restaurant_id = p_restaurant and action = 'pin_failed' and created_at > now() - interval '5 minutes') >= 8 then
    raise exception 'TOO_MANY_ATTEMPTS';
  end if;
  s := public.pos_find_pin(p_restaurant, p_pin);
  if s.id is null or s.role <> 'manager' then
    insert into public.audit_log(restaurant_id, action, detail) values (p_restaurant, 'pin_failed', '{"for":"approval"}');
    return jsonb_build_object('ok', false);
  end if;
  insert into public.pos_sessions(restaurant_id, staff_id, expires_at) values (p_restaurant, s.id, now() + interval '2 minutes') returning token into v;
  return jsonb_build_object('ok', true, 'approval', v, 'name', s.name);
end $$;
revoke execute on function public.pos_manager_approve(uuid, text) from public, anon;
grant execute on function public.pos_manager_approve(uuid, text) to authenticated;

create or replace function public.pos_approval(p_restaurant uuid, p_auth jsonb, p_op public.pos_staff)
returns uuid language plpgsql security definer set search_path = public as $$
declare m uuid; v_tok uuid;
begin
  if not (select pos_pin_required from public.restaurants where id = p_restaurant) then return null; end if;
  if p_op.role = 'manager' then return p_op.id; end if;
  begin v_tok := nullif(p_auth->>'approval', '')::uuid; exception when others then v_tok := null; end;
  if v_tok is not null then
    select st.id into m from public.pos_sessions ps join public.pos_staff st on st.id = ps.staff_id
     where ps.token = v_tok and ps.restaurant_id = p_restaurant and st.active and st.role = 'manager' and ps.ended_at is null and ps.expires_at > now();
  end if;
  if m is null then raise exception 'MANAGER_REQUIRED'; end if;
  update public.pos_sessions set ended_at = now() where token = v_tok;  -- one approval, one action
  return m;
end $$;
revoke execute on function public.pos_approval(uuid, jsonb, public.pos_staff) from public, anon, authenticated;
