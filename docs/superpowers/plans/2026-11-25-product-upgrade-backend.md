# 产品升级后台接通 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把「产品升级」从纯前端原型接到真实后台（赛道入口、SIF 前 48 缓存、送 VOC、汇总与方案），用详细测试验证后交给 Hongyan 看报告；本次不上线。

**Architecture:** 前端仍是 zeldaaiamz1 静态页（分支 `proto/product-upgrade`）。选品与 SIF 缓存、LLM 汇总走 sif-root-finder 的新路由（只增不改旧接口）。送 VOC 与进度复用现有 `voc_submit_task` / `voc_tasks`（用户 JWT）。报告 `/*DATA*/` 由前端用现有 storage 权限下载后，只把标签摘要交给汇总接口。运行结果、改进点、方案写入 Supabase 项目 `gblvyeyoojrgtoipnkag` 新表（RLS：仅本人）。

**Tech Stack:** 静态 HTML/vanilla JS；Python 3（sif-root-finder）；Supabase Postgres + RLS；SIF `market_get_keyword_competition`（2 点，按关键词+站点+日期缓存）；豆包 `doubao-seed-2-0-mini-260428`；pytest + 浏览器 e2e（Playwright / e2e）。

**Spec:** 本对话任务体（Hongyan pt126u「接好，调用skill测试好，再上线。测试流程要详细完善」）及页面已确认的产品升级规划。测试清单见 `product-upgrade/TEST_PLAN.md`。

## Global Constraints

- 不推 `zeldaaiamz1` 的 `main`，不部署 GitHub Pages；上线必须等 Hongyan 再看测试报告后自己说「上线」。
- 不改线上 main 的 root-finder 前端；赛道卡按钮和「切换工具」菜单只写在 `proto/product-upgrade`。
- 新表只建在 `gblvyeyoojrgtoipnkag`；严禁改 `oiymgpargbesvcfxyksj` 与 `public.sel_keyword_log`。
- 后端只给 sif-root-finder 加新路由；改前备份每个文件；只重启该服务；验证旧 `/api/lanes`、`/api/health` 仍可用。
- 不碰 voc-worker、keyword-battle-worker、其他 `/opt` 目录。
- 日志、对话、提交里不出现密钥。JWT 必须校验。
- 费用：SIF 仅 2 点/词且按日缓存；LLM 只吃标签摘要；真实付费调用至多一轮（2 点 + 一次 VOC ≤¥5），其余用 fixture。
- 登录：与 voc/root-finder 一样 `getSession`；`?demo=1` / localhost 跳过登录不得在 github.io 生效。示例数据横幅仅演示模式显示。
- 送 VOC：`p_count=100`，`include_variants`，名称 `产品升级·<keyword>`，展示预估费用，遵守现有 ¥5/任务上限。

## Review Focus

- 未登录或伪造 JWT 访问新接口 → 401，且不打 SIF / LLM。
- 同一关键词同一天重复打开 → 命中缓存，SIF 调用次数为 0。
- LLM 返回缺字段或非法 JSON → 校验失败后走 fallback，页面仍能展示且标明示例/降级，不 500。
- 其他用户的 `product_upgrade_*` 行 → RLS 拒绝读改。
- 评论数 <50 的商品 → 选择列表中完全不出现；失败/未收录 ASIN 被跳过并标记，不进入汇总。

## File map

- Create: `product-upgrade/selection.js` — 隐藏 <50、去重、自动勾选 7、上限 7、排序规则（前后端测试共用语义）。
- Create: `product-upgrade/server/product_upgrade.py` — 目录缓存、ASIN 查询、摘要聚合与 schema 校验。
- Create: `product-upgrade/server/test_product_upgrade.py` — 后端单测。
- Create: `product-upgrade/tests/selection.test.js` — 前端规则单测。
- Create: `product-upgrade/migrations/20261125_product_upgrade.sql` — 新表 + RLS。
- Create: `product-upgrade/TEST_PLAN.md`、`product-upgrade/TEST_REPORT.md`。
- Modify: sif-root-finder `cloud_server.py`（部署时；先备份）只增加 `/api/product-upgrade/*`。
- Modify: `product-upgrade/app.js`、`index.html` — 真数据路径、深链、送 VOC、轮询、汇总、持久化、生产登录。
- Modify (本分支 only): `tool/index.html` 切换工具菜单；`root-finder/library.js`（及结果卡若适用）加「产品升级」按钮。

## Endpoints

- `GET /api/product-upgrade/catalog?keyword=&market=US&lane=`  
  JWT 必填。若有 lane，从现有 `GET /api/lanes` 数据源取该赛道 10 个 ASIN。未命中缓存则调用 `market_get_keyword_competition`（2 点，`top_competitors` 取前 48–100），按 `keyword|market|YYYY-MM-DD`（北京日）写入本地 sqlite。返回可见商品（评论 ≥50）、赛道 10 标记、`suggestedAsins`（最多 7）、`hiddenBelow50`、`cacheHit`。
- `GET /api/product-upgrade/asin?asin=`  
  只查已有 asin 缓存；没有则返回占位（不花 2 点打 profile）。
- `POST /api/product-upgrade/aggregate`  
  JWT 必填。Body：`{ keyword, asins, summaries, failedAsins? }`（summaries 为报告 `/*DATA*/` 的标签摘要，禁止传原始评论）。调用 mini 模型，输出全部 VOC 需求（不截断）+ 3 条 AI 潜在需求（source、needType、urgency、ease、basis、quotes）和 3 个按成本升序的方案。schema 校验失败则 fallback。
- 送 VOC / 进度：前端直接走现有 RPC 与 `voc_tasks`（不新开提交接口）。复用：若用户历史已完成任务覆盖某 ASIN（同 100 条 + include_variants），卡片标「复用」；提交时尽量只送未复用 ASIN；若摘要无法按 ASIN 拆开，在 TEST_REPORT 写明限制。

## Tables (`gblvyeyoojrgtoipnkag` only)

- `product_upgrade_runs(id, user_id, keyword, market, lane_id, asins text[], voc_task_ids text[], status, failed_asins jsonb, created_at, updated_at)`
- `product_upgrade_points(id, run_id, user_id, source, need_type, urgency, ease, title, basis, quotes jsonb, evidence jsonb, sort_rank, is_user_added, created_at)`
- `product_upgrade_plans(id, run_id, user_id, cost_tier, cost_order, title, note, changes jsonb, solves jsonb, is_user_added, created_at)`
- RLS：`TO authenticated` 且 `(select auth.uid()) = user_id`；UPDATE 带 `WITH CHECK`。索引 `(user_id, created_at desc)`、`(run_id)`。

## Tasks

### Task 1: 选择与排序纯函数 + 单测
- 测试先写后实现。覆盖：隐藏 <50、max 7、自动勾选（评论多优先，同分评分低优先）、手动 ASIN 去重、急需度降序+难度升序、新增功能不改变排序。

### Task 2: 后端模块单测 + 实现
- JWT 拒绝（不调用 SIF/LLM）；缓存命中不再打 SIF；聚合 JSON schema 与畸形 fallback；失败 ASIN 跳过并标记。用 fake SIF / fake LLM。

### Task 3: 新表 + RLS 测试
- 只在 `gblvyeyoojrgtoipnkag` 迁移。用第二个用户 token 或 `SET request.jwt.claim.sub` 证明跨用户不可读。

### Task 4: 接通前端（本分支）
- 深链 `product-upgrade/?kw=&market=US&lane=`；登录与横幅规则；送 VOC 预估+提交+轮询+报告链接；结果页筛选/标红/加观察后刷新仍在；重新生成方案；菜单与赛道卡按钮。

### Task 5: 部署新路由（备份、只重启 sif-root-finder）+ 旧接口冒烟

### Task 6: 按 TEST_PLAN 跑完：单测、接口、RLS、e2e 截图（mock 为主；真实付费至多一轮，优先复用已有 VOC 报告做免费汇总）。写 TEST_REPORT.md。code review + 上线前自查。不推 main。
