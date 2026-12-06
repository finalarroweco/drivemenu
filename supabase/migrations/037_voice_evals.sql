-- Voice-ordering test bank (test database only): the cases, each run's results, and the runner's access token.
-- voice_settings lets the live cashier's rules be tuned without a deploy (row id 1, rt_rules; {NEED} = details the order needs).
create table if not exists voice_eval_cases (n int primary key, id text unique, grp text, c jsonb);
create table if not exists voice_evals (
  id bigserial primary key, created_at timestamptz default now(), run text, case_id text, grp text, voice text, noise boolean,
  passed boolean, why jsonb, said jsonb, got jsonb, error text);
create table if not exists voice_eval_cfg (token text primary key);
create table if not exists voice_settings (id int primary key, rt_rules text, updated_at timestamptz default now());
alter table voice_eval_cases enable row level security;
alter table voice_evals enable row level security;
alter table voice_eval_cfg enable row level security;
alter table voice_settings enable row level security;
