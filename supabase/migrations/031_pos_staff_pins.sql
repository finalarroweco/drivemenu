-- ===== POS staff PINs, manager approval and an audit log =====
alter table public.restaurants add column pos_pin_required boolean not null default false,
  add column pos_autolock_min int not null default 0 check (pos_autolock_min between 0 and 120);
grant update (pos_pin_required, pos_autolock_min) on public.restaurants to authenticated;

create table public.pos_staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  pin_hash text not null,
  role text not null default 'cashier' check (role in ('cashier','manager')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.pos_staff(restaurant_id);
alter table public.pos_staff enable row level security;
revoke all on public.pos_staff from anon, authenticated;   -- only through the functions below; the PIN hash never leaves the server

create table public.pos_sessions (
  token uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  staff_id uuid not null references public.pos_staff(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 hours',
  ended_at timestamptz
);
alter table public.pos_sessions enable row level security;
revoke all on public.pos_sessions from anon, authenticated;

create table public.audit_log (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  staff_id uuid references public.pos_staff(id) on delete set null,
  approved_by uuid references public.pos_staff(id) on delete set null,
  user_id uuid default auth.uid(),
  action text not null,
  order_id uuid references public.orders(id) on delete set null,
  amount numeric(10,3),
  detail jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_log(restaurant_id, created_at desc);
alter table public.audit_log enable row level security;
create policy "owners read audit" on public.audit_log for select to authenticated using (public.is_owner(restaurant_id));
revoke insert, update, delete on public.audit_log from anon, authenticated;

alter table public.orders add column staff_id uuid references public.pos_staff(id) on delete set null;

-- owner: manage staff
create or replace function public.pos_staff_list(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_member(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role, 'active', active) order by role desc, name)
                   from public.pos_staff where restaurant_id = p_restaurant), '[]'::jsonb);
end $$;

create or replace function public.pos_staff_save(p_restaurant uuid, p_id uuid, p_name text, p_pin text, p_role text, p_active boolean)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v uuid := p_id;
begin
  if not public.is_owner(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  if p_role not in ('cashier','manager') then raise exception 'BAD_ROLE'; end if;
  if p_pin is not null and p_pin !~ '^\d{4,6}$' then raise exception 'BAD_PIN_FORMAT'; end if;
  if p_pin is not null and exists (select 1 from public.pos_staff where restaurant_id = p_restaurant and id is distinct from p_id and pin_hash = crypt(p_pin, pin_hash)) then
    raise exception 'PIN_TAKEN';
  end if;
  if v is null then
    if p_pin is null then raise exception 'BAD_PIN_FORMAT'; end if;
    insert into public.pos_staff(restaurant_id, name, pin_hash, role, active) values (p_restaurant, trim(p_name), crypt(p_pin, gen_salt('bf', 8)), p_role, coalesce(p_active, true)) returning id into v;
  else
    update public.pos_staff set name = trim(p_name), role = p_role, active = coalesce(p_active, active),
           pin_hash = case when p_pin is not null then crypt(p_pin, gen_salt('bf', 8)) else pin_hash end
     where id = v and restaurant_id = p_restaurant;
    if not found then raise exception 'NOT_FOUND'; end if;
    if p_pin is not null or p_active = false then update public.pos_sessions set ended_at = now() where staff_id = v and ended_at is null; end if;
  end if;
  return v;
end $$;

create or replace function public.pos_staff_delete(p_restaurant uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  delete from public.pos_staff where id = p_id and restaurant_id = p_restaurant;
end $$;

-- find the active staff member with this PIN (internal)
create or replace function public.pos_find_pin(p_restaurant uuid, p_pin text)
returns public.pos_staff language plpgsql stable security definer set search_path = public, extensions as $$
declare s public.pos_staff;
begin
  if p_pin is null or p_pin !~ '^\d{4,6}$' then return null; end if;
  select * into s from public.pos_staff where restaurant_id = p_restaurant and active and pin_hash = crypt(p_pin, pin_hash) limit 1;
  return s;
end $$;

create or replace function public.pos_login(p_restaurant uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.pos_staff; v uuid;
begin
  if not public.is_member(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  if (select count(*) from public.audit_log where restaurant_id = p_restaurant and action = 'pin_failed' and created_at > now() - interval '5 minutes') >= 8 then
    raise exception 'TOO_MANY_ATTEMPTS';
  end if;
  s := public.pos_find_pin(p_restaurant, p_pin);
  if s.id is null then
    insert into public.audit_log(restaurant_id, action) values (p_restaurant, 'pin_failed');
    return jsonb_build_object('ok', false);
  end if;
  insert into public.pos_sessions(restaurant_id, staff_id) values (p_restaurant, s.id) returning token into v;
  insert into public.audit_log(restaurant_id, staff_id, action) values (p_restaurant, s.id, 'login');
  return jsonb_build_object('ok', true, 'token', v, 'staff', jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role));
end $$;

create or replace function public.pos_logout(p_token uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.pos_sessions set ended_at = now() where token = p_token and ended_at is null;
end $$;

-- who is working: with PINs switched on every POS action needs a live session (offline replays may use an expired one)
create or replace function public.pos_operator(p_restaurant uuid, p_auth jsonb, p_allow_expired boolean default false)
returns public.pos_staff language plpgsql stable security definer set search_path = public as $$
declare s public.pos_staff; v_tok uuid;
begin
  begin v_tok := nullif(p_auth->>'token', '')::uuid; exception when others then v_tok := null; end;
  if v_tok is not null then
    select st.* into s from public.pos_sessions ps join public.pos_staff st on st.id = ps.staff_id
     where ps.token = v_tok and ps.restaurant_id = p_restaurant and st.active
       and (p_allow_expired or (ps.ended_at is null and ps.expires_at > now()));
  end if;
  if s.id is null and (select pos_pin_required from public.restaurants where id = p_restaurant) then raise exception 'PIN_REQUIRED'; end if;
  return s;
end $$;

-- sensitive actions (discount, void, cancel, closing the shift): a manager on shift, or a manager PIN typed for this action
create or replace function public.pos_approval(p_restaurant uuid, p_auth jsonb, p_op public.pos_staff)
returns uuid language plpgsql security definer set search_path = public as $$
declare m public.pos_staff;
begin
  if not (select pos_pin_required from public.restaurants where id = p_restaurant) then return null; end if;
  if p_op.role = 'manager' then return p_op.id; end if;
  m := public.pos_find_pin(p_restaurant, p_auth->>'manager_pin');
  if m.id is null or m.role <> 'manager' then
    if coalesce(p_auth->>'manager_pin', '') <> '' then insert into public.audit_log(restaurant_id, staff_id, action) values (p_restaurant, p_op.id, 'pin_failed'); end if;
    raise exception 'MANAGER_REQUIRED';
  end if;
  return m.id;
end $$;

create or replace function public.audit(p_restaurant uuid, p_staff uuid, p_approved uuid, p_action text, p_order uuid, p_amount numeric, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log(restaurant_id, staff_id, approved_by, action, order_id, amount, detail) values (p_restaurant, p_staff, p_approved, p_action, p_order, p_amount, p_detail);
$$;

revoke execute on function public.pos_find_pin(uuid, text), public.pos_operator(uuid, jsonb, boolean), public.pos_approval(uuid, jsonb, public.pos_staff),
  public.audit(uuid, uuid, uuid, text, uuid, numeric, jsonb) from public, anon, authenticated;
revoke execute on function public.pos_staff_list(uuid), public.pos_staff_save(uuid, uuid, text, text, text, boolean), public.pos_staff_delete(uuid, uuid),
  public.pos_login(uuid, text), public.pos_logout(uuid) from public, anon;
grant execute on function public.pos_staff_list(uuid), public.pos_staff_save(uuid, uuid, text, text, text, boolean), public.pos_staff_delete(uuid, uuid),
  public.pos_login(uuid, text), public.pos_logout(uuid) to authenticated;
