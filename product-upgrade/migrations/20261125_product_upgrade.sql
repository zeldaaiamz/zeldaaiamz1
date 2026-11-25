-- 产品升级：运行记录、改进点、方案。仅项目 gblvyeyoojrgtoipnkag。
-- RLS：已登录用户只能读写自己的行。

create table public.product_upgrade_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  keyword text not null,
  market text not null default 'US',
  lane_id text,
  asins text[] not null default '{}',
  voc_task_ids text[] not null default '{}',
  status text not null default 'pick',
  failed_asins jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_upgrade_runs_status_chk
    check (status in ('pick', 'voc', 'aggregating', 'done', 'failed'))
);

create table public.product_upgrade_points (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.product_upgrade_runs (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  source text not null,
  need_type text not null,
  urgency text not null,
  ease text not null,
  title text not null,
  basis text not null default '',
  quotes jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '{}'::jsonb,
  sort_rank integer,
  is_user_added boolean not null default false,
  created_at timestamptz not null default now(),
  constraint product_upgrade_points_source_chk check (source in ('voc', 'ai', 'mine')),
  constraint product_upgrade_points_type_chk check (need_type in ('feature_add', 'improve')),
  constraint product_upgrade_points_urgency_chk check (urgency in ('high', 'mid', 'low')),
  constraint product_upgrade_points_ease_chk check (ease in ('easy', 'mid', 'hard'))
);

create table public.product_upgrade_plans (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.product_upgrade_runs (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  cost_tier text not null,
  cost_order integer not null,
  title text not null,
  note text not null default '',
  changes jsonb not null default '[]'::jsonb,
  solves jsonb not null default '[]'::jsonb,
  is_user_added boolean not null default false,
  created_at timestamptz not null default now(),
  constraint product_upgrade_plans_tier_chk check (cost_tier in ('低', '中', '高'))
);

create index product_upgrade_runs_user_created_idx
  on public.product_upgrade_runs (user_id, created_at desc);
create index product_upgrade_points_run_idx
  on public.product_upgrade_points (run_id);
create index product_upgrade_plans_run_idx
  on public.product_upgrade_plans (run_id);

alter table public.product_upgrade_runs enable row level security;
alter table public.product_upgrade_points enable row level security;
alter table public.product_upgrade_plans enable row level security;

revoke all on table public.product_upgrade_runs from anon, public;
revoke all on table public.product_upgrade_points from anon, public;
revoke all on table public.product_upgrade_plans from anon, public;

grant select, insert, update, delete on table public.product_upgrade_runs to authenticated;
grant select, insert, update, delete on table public.product_upgrade_points to authenticated;
grant select, insert, update, delete on table public.product_upgrade_plans to authenticated;

create policy product_upgrade_runs_select on public.product_upgrade_runs
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy product_upgrade_runs_insert on public.product_upgrade_runs
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy product_upgrade_runs_update on public.product_upgrade_runs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy product_upgrade_runs_delete on public.product_upgrade_runs
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy product_upgrade_points_select on public.product_upgrade_points
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy product_upgrade_points_insert on public.product_upgrade_points
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy product_upgrade_points_update on public.product_upgrade_points
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy product_upgrade_points_delete on public.product_upgrade_points
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy product_upgrade_plans_select on public.product_upgrade_plans
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy product_upgrade_plans_insert on public.product_upgrade_plans
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy product_upgrade_plans_update on public.product_upgrade_plans
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy product_upgrade_plans_delete on public.product_upgrade_plans
  for delete to authenticated
  using ((select auth.uid()) = user_id);
