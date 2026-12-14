-- Restaurant-wide default for automatic printing on the cashier screen ('off' | 'new' | 'accept').
-- A device that saved its own printer setting keeps it; a device that never did uses this.
alter table public.restaurants add column if not exists print_auto text check (print_auto in ('off','new','accept'));
grant update (print_auto) on public.restaurants to authenticated;
