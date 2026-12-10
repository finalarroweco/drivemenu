-- Per-restaurant default for the POS "send to kitchen" box (a cashier's own choice on a device still wins).
alter table public.restaurants add column if not exists pos_send_kitchen boolean not null default false;
