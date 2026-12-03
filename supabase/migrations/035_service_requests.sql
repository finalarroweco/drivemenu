-- A restaurant owner asks to add a service from the dashboard; we get an email and the request shows in the admin page.
create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  service text not null check (service in ('drive_thru','tables','pickup','emenu','pos','kds','inventory','loyalty')),
  contact_name text check (contact_name is null or length(contact_name) <= 60),
  contact_phone text check (contact_phone is null or length(contact_phone) <= 20),
  note text check (note is null or length(note) <= 500),
  requested_by uuid references auth.users(id) on delete set null default auth.uid(),
  status text not null default 'new' check (status in ('new','done','declined')),
  notified_at timestamptz,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.service_requests(restaurant_id, created_at desc);
create index on public.service_requests(status, created_at desc);
alter table public.service_requests enable row level security;
create policy "members read own requests" on public.service_requests for select to authenticated
  using (public.is_member(restaurant_id) or public.is_platform_admin());
revoke insert, update, delete on public.service_requests from anon, authenticated;

-- owner sends a request; one open request per service at a time
create or replace function public.request_service(p_restaurant uuid, p_service text, p_name text, p_phone text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_owner(p_restaurant) then raise exception 'NOT_ALLOWED'; end if;
  if p_service not in ('drive_thru','tables','pickup','emenu','pos','kds','inventory','loyalty') then raise exception 'BAD_SERVICE'; end if;
  if public.service_active(p_restaurant, p_service) then raise exception 'SERVICE_ALREADY_ACTIVE'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7 then raise exception 'PHONE_REQUIRED'; end if;
  select id into v from public.service_requests where restaurant_id = p_restaurant and service = p_service and status = 'new';
  if v is not null then return v; end if;
  if (select count(*) from public.service_requests where restaurant_id = p_restaurant and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'REQUEST_LIMIT';
  end if;
  insert into public.service_requests(restaurant_id, service, contact_name, contact_phone, note)
  values (p_restaurant, p_service, left(nullif(trim(p_name), ''), 60), left(trim(p_phone), 20), left(nullif(trim(p_note), ''), 500))
  returning id into v;
  return v;
end $$;

-- platform admin: mark a request handled
create or replace function public.admin_set_request(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'NOT_ALLOWED'; end if;
  if p_status not in ('new','done','declined') then raise exception 'BAD_STATUS'; end if;
  update public.service_requests set status = p_status, handled_at = case when p_status = 'new' then null else now() end where id = p_id;
end $$;

revoke execute on function public.request_service(uuid, text, text, text, text), public.admin_set_request(uuid, text) from public, anon;
grant execute on function public.request_service(uuid, text, text, text, text), public.admin_set_request(uuid, text) to authenticated;
