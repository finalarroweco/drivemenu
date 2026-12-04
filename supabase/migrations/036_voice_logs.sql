-- What the voice assistant heard and did, per phrase, to find wrong additions.
-- Written only by the voice-order edge function (service role); nobody else can read it.
create table if not exists public.voice_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  kind text not null default 'order',
  transcript text,
  previous text,
  asked text,
  ai jsonb,
  actions jsonb,
  ms integer
);
alter table public.voice_logs enable row level security;
create index if not exists voice_logs_created_idx on public.voice_logs (created_at desc);
alter table public.voice_logs add column if not exists timing jsonb;
