-- Per-restaurant business day: the day ends at day_start_hour (local time) instead of midnight.
-- Order numbers restart, and reports group days, at that hour.
alter table public.restaurants add column if not exists day_start_hour int not null default 0 check (day_start_hour between 0 and 12);

do $$
declare d text; f text;
  old_cmp text := '(created_at at time zone r.timezone)::date = (now() at time zone r.timezone)::date';
  new_cmp text := '((created_at at time zone r.timezone) - make_interval(hours => r.day_start_hour))::date = ((now() at time zone r.timezone) - make_interval(hours => r.day_start_hour))::date';
begin
  -- order numbering
  foreach f in array array['place_order','pos_create_order','check_open'] loop
    for d in select pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f loop
      if position(old_cmp in d) > 0 then execute replace(d, old_cmp, new_cmp); end if;
    end loop;
  end loop;

  -- owner_report (has r = the restaurant)
  d := pg_get_functiondef('public.owner_report'::regproc);
  d := replace(d, 'v_start := p_from::timestamp at time zone tz; v_end := (p_to + 1)::timestamp at time zone tz;',
                  'v_start := (p_from::timestamp + make_interval(hours => r.day_start_hour)) at time zone tz; v_end := ((p_to + 1)::timestamp + make_interval(hours => r.day_start_hour)) at time zone tz;');
  d := replace(d, 'p_start := (p_from - v_days)::timestamp at time zone tz;',
                  'p_start := ((p_from - v_days)::timestamp + make_interval(hours => r.day_start_hour)) at time zone tz;');
  d := replace(d, '(created_at at time zone tz)::date dd', '((created_at at time zone tz) - make_interval(hours => r.day_start_hour))::date dd');
  d := replace(d, 'extract(dow from created_at at time zone tz)', 'extract(dow from (created_at at time zone tz) - make_interval(hours => r.day_start_hour))');
  execute d;

  -- owner_report_rows (CSV export)
  d := pg_get_functiondef('public.owner_report_rows'::regproc);
  d := replace(d, 'and o.created_at >= (p_from::timestamp at time zone tz)',
                  'and o.created_at >= ((p_from::timestamp + make_interval(hours => (select day_start_hour from public.restaurants where id = p_restaurant))) at time zone tz)');
  d := replace(d, 'and o.created_at <  ((p_to + 1)::timestamp at time zone tz)',
                  'and o.created_at <  (((p_to + 1)::timestamp + make_interval(hours => (select day_start_hour from public.restaurants where id = p_restaurant))) at time zone tz)');
  execute d;
end $$;
grant update (day_start_hour) on public.restaurants to authenticated;
