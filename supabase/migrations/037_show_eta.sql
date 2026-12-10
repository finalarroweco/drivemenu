-- Per-restaurant switch to hide the waiting time from customers (menu, checkout, tracking page).
alter table public.restaurants add column if not exists show_eta boolean not null default true;

-- Return the switch with the order so the tracking page can hide the countdown.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.get_order(uuid,uuid)'::regprocedure);
  if position('show_eta' in d) = 0 then
    d := replace(d, '''phone'', r.phone)', '''phone'', r.phone, ''show_eta'', r.show_eta)');
    execute d;
  end if;
end $$;
