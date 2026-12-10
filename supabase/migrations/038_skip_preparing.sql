-- Per-restaurant switch: no "preparing" stage. The cashier accepts (pending -> ready),
-- the runner taps "delivered" (ready -> completed).
alter table public.restaurants add column if not exists skip_preparing boolean not null default false;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.get_order(uuid,uuid)'::regprocedure);
  if position('skip_preparing' in d) = 0 then
    d := replace(d, '''show_eta'', r.show_eta)', '''show_eta'', r.show_eta, ''skip_preparing'', r.skip_preparing)');
    execute d;
  end if;
end $$;
