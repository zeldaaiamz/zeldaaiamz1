-- 产品升级运行记录增加赛道/商品快照，供仅带 run 的链接恢复中文名、标签、周搜索量和商品顺序。
alter table public.product_upgrade_runs
  add column if not exists snapshot jsonb not null default '{}'::jsonb;
