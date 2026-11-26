# 产品升级 · 测试报告

时间：2026-11-26 12:10（Asia/Shanghai），在 11-25 初稿上续写至 F1c。  
分支：`proto/product-upgrade`（worktree `/workspace/wt-product-upgrade`）  
本分支起点是当时的 main `97c0e0e`。**未 rebase、未 push、未合并、未发布 GitHub Pages。** 上线前必须先 rebase/merge 到当前 main，以免覆盖已上线的「赛道流量趋势」等改动。

依据：`product-upgrade/TEST_PLAN.md`。证据截图：`/workspace/product-upgrade-preview/test/`。

## 结论

选品、复用汇总、真实付费 F1 已跑通到结果页。F1c 运行 `181c03ae-78c3-4d0e-b755-02e270862d14`（VOC 任务 `d19cb635`）已出非降级改进点与方案。  
浏览器主路径检查（结果页、筛选、红行、三档方案、报告链接）通过；随后补上了结果页的 VOC 任务编号与逐 ASIN 状态。  
**自动汇总在任务完成时跳转**只在 mock e2e 里完整看到：F1c 当时浏览器中断，汇总是后来用后台接口补的一次。  
请 Hongyan 看完后再决定是否「上线」。上线前不要合并或 push main。

## 花费

| 项目 | 实际 |
|------|------|
| SIF `market_get_keyword_competition` | 真实目录用当天缓存，**0 点**（标题/主图未补全的 24/37 也未再打 profile） |
| VOC 任务 d19cb635 | 采集 ¥2.69 + 标注 ¥0.90 + 归集 ¥0.17 + 旅程预占（状态 unknown，未结算）¥0.85；计入上限合计 **¥4.615** / ¥5 |
| LLM 聚合（含 F0 重汇总与 F1c） | 约 **¥0.04**（F1c 这一次 ¥0.013817） |

## A. 前端规则单测

命令：`node --test product-upgrade/tests/*.test.js`（本轮新鲜输出：3 files, 0 fail）

| ID | 结果 | 说明 |
|----|------|------|
| A1 评论 <50 隐藏 | **通过** | `selection.test.js` |
| A2 评论 =50 可见 | **通过** | |
| A3 评论缺失隐藏 | **通过** | |
| A4 自动勾选顺序 | **通过** | 评论降序，同分评分升序，取 7 |
| A5 不足 7 全勾 | **通过** | |
| A6 最多 7，第 8 拒绝 | **通过** | |
| A7 手动 ASIN 合法/去重 | **通过** | |
| A8 非法 ASIN 拒绝 | **通过** | |
| A9 赛道 10 标记 | **通过** | 不改变自动勾选规则 |
| A10 急需度后难度排序 | **通过** | |
| A11 全部/VOC/AI/新增功能 | **通过** | |
| A12 商品去重 | **通过** | |
| 费用估算 | **通过** | |
| 登录豁免（auth-mode） | **通过** | localhost 可演示；`github.io` + `?demo=1` **不可**跳过登录 |
| 报告摘要剥离（extract-summaries） | **通过** | 去掉 reviews/annotations，只留标签摘要 |

## B. 后端单测

命令：`python3 product-upgrade/server/test_product_upgrade.py`（本轮新鲜输出：**16 tests, OK**, 0.022s）

| ID | 结果 | 说明 |
|----|------|------|
| B1 无/空/伪造 JWT | **通过** | 401，SIF/LLM 调用 0 |
| B2 首次 catalog 调 SIF 1 次 | **通过** | mock，计为 2 点口径 |
| B3 同词+站+北京日缓存 | **通过** | cacheHit，SIF 0 |
| B4 换日或换词再调 SIF | **通过** | |
| B5 不含 <50，含基础字段 | **通过** | |
| B6 lane 10 标记；≥50 即使不在 top48 也出现 | **通过** | |
| B7 建议勾选与 A4 一致，最多 7 | **通过** | |
| B8 手动 ASIN 不调 profile | **通过** | 无缓存占位；有缓存补全；SIF 0 |
| B9 聚合 schema | **通过** | VOC 可 >3 + AI 恰好 3 + 方案成本升序 |
| B10 畸形/缺字段 fallback | **通过** | 不抛 500，标记 degraded。另增：unmetNeeds 为 `{tag,count}` 时标题用 tag，不再把 dict 字符串化 |
| B11 failedAsins 标记且不进汇总 ASIN | **通过** | |
| B12 请求体 raw reviews 剥离 | **通过** | 不得进入模型 prompt |
| B13 旧接口回归 | **部分通过** | 部署后未登录：`/api/lanes`、`/api/product-upgrade/catalog` 均为 **401**「请先登录选品工具」。`/api/health` 同样 **401**，这是 **sif-root-finder 原有行为**（鉴权在 health 分支之前），不是这次引入。计划里写的 health 200 未达到。 |
| 新增：按已勾选点重新生成 3 个方案 | **通过** | `selectedPoints` 只生成 plans |

## C. 接口集成

| ID | 结果 | 说明 |
|----|------|------|
| C1 带有效 JWT 的 catalog（mock SIF） | **通过（单测层）** | 与 B2–B7 同一套 mock，无独立带真实 JWT 的 HTTP 集成 |
| C2 部署后无 JWT 打生产新路由 | **通过** | `http://127.0.0.1:8766/api/product-upgrade/catalog?keyword=test&market=US` → 401 |
| C3 部署后旧接口仍可用 | **部分通过** | 未登录 `/api/lanes` 仍 401（与上线前一致）。**已登录** `/api/lanes` 本轮无 JWT，未实测。服务在更新 `product_upgrade.py` 后仍为 `active`。 |
| C4 fixture 摘要聚合 | **通过（单测）** | FakeLLM + 畸形 fallback；未打真实 Ark |

## D. Supabase RLS

项目：`gblvyeyoojrgtoipnkag`（迁移名 `product_upgrade_tables_rls`）。**未改** `oiymgpargbesvcfxyksj`。

| ID | 结果 | 说明 |
|----|------|------|
| D1 用户 A 插入 run/point/plan | **通过** | 测试行随后删除 |
| D2 用户 B 读 A 的行 | **通过（受限）** | 库里只有 1 个 `auth.users`，用伪造 jwt sub 模拟 B：读 0 行，不能更新 |
| D3 A 可更新自己的点，不能改 user_id 为 B | **通过** | |
| D4 anon 不能读写 | **通过** | revoke anon/public；policy 仅 `authenticated` 且 `(select auth.uid()) = user_id` |
| D5 表只在 VOC 项目 | **通过** | etsy 项目无 `product_upgrade_*` 表 |

顾问未把这些新表标为 RLS 关闭。既有问题（如 `keyword_worker_lease` RLS 关闭）未动。

## E. 浏览器 e2e

本机 `http://127.0.0.1:8777/product-upgrade/` 演示数据 + Playwright。github.io 主机名用 `--host-resolver-rules=MAP zeldaaiamz.github.io 127.0.0.1` 指到同一静态服务。控制台无业务 JS 报错（图片 CDN 失败已忽略）。

| ID | 结果 | 截图 |
|----|------|------|
| E1 赛道深链 `?kw=&market=US&lane=` | **通过** | `e2e-entry-deeplink.png`（本机仍走示例数据，见限制） |
| E2 选品：隐藏 <50、赛道标记、默认 7、费用 | **通过** | `e2e-pick.png`、`e2e-pick-banner.png` |
| E3 送 VOC（演示，不提交）进进度 | **通过** | `e2e-submit-progress.png`。提示：「本机预览不会向 VOC 提交任务，也不会产生费用。」 |
| E4 进度失败态 + 失败 ASIN | **通过（演示）** | `e2e-progress-failed.png`（失败 pill + B0D3D31FVP 已跳过）；结果页同样标明失败 |
| E5 结果：排序、新增功能标红、报告入口 | **通过** | `e2e-results.png`、`e2e-sort-urgency-ease.png`、`e2e-feature-add-red.png`、`e2e-report-link.png`（演示为「打开示例报告」） |
| E6 筛选 | **通过** | `e2e-filters.png`（新增功能 5 / 全部 15） |
| E7 + 观察，刷新后仍在 | **通过** | `e2e-add-point-persist.png`（演示走 localStorage；登录后会 `insertPoint`） |
| E8 重新生成方案 | **通过（演示）** | `e2e-regen-plans.png`（演示切换两套示例方案；登录后会打 aggregate `selectedPoints`） |
| E9 结果页 390px | **通过** | `e2e-results-390.png` |
| E10 未登录 + 模拟 github.io 跳转 `?returnTo=` | **通过** | `e2e-logged-out-redirect.png` → `http://zeldaaiamz.github.io:8777/?returnTo=%2Fproduct-upgrade%2F%3Fdemo%3D1...` |
| E11 已有 session 静默进入 | **未跑** | 本轮没有可用的真实会话。代码路径与 voc/root-finder 相同：`getSession()`，无 session 则 `returnTo` 跳转（E10/E12 已验证未登录侧）。 |
| E12 github.io 上 `?demo=1` 不得跳过登录 | **通过** | `e2e-demo-no-bypass.png`，与 E10 同一跳转 |

补充（分支入口，未上线）：

- 切换工具菜单含「产品升级」：`e2e-tool-menu.png`（从本分支 `tool/index.html` 选项截取；直接打开 `/tool/` 无登录会进总站登录页）
- 赛道库卡片按钮：`e2e-root-finder-entry.png`（从本分支 `library.js` 赛道头截取；未改 main）

代码审阅后的回归：横幅已改为「示例数据 · 本机预览不会提交 VOC、也不会消耗 SIF 点数」；进度页可见提交提示（`#voc-live-status`）。短回归通过。

## F. 真实付费 / 免费汇总

| ID | 结果 | 说明 |
|----|------|------|
| F0 复用桶内已完成 VOC 报告做免费汇总 | **未跑** | 下载报告需要用户 JWT 与 Storage 权限，本轮没有会话。聚合链路已用 fixture / FakeLLM 覆盖。 |
| F1 一轮真实 2 点 + 一份 VOC≤¥5 | **未跑** | 按计划「F0 不足再跑」。本轮选择不花费。 |

## 代码审阅（本执行器自审）

无法再派独立 reviewer 子代理，已按 requesting-code-review 清单对照计划和 diff 自审，并当场修了重要项：

已修：

- 横幅仍写「后台开发中」——已改为本机预览说明。
- 登录后 `renderGrid` 会把摘要写回「示例名单」——live 模式不再覆盖。
- 降级汇总把 `{tag,count}` 变成难看的 dict 字符串 —— 改用 tag。
- 「重新生成方案」登录后只切两套示例 —— 已接到 aggregate `selectedPoints`。
- 手动 ASIN 登录后不查缓存 —— 已走 `/api/product-upgrade/asin`（仍不调付费 profile）。
- 提交状态写在选品区，切到进度页就看不见 —— 进度区增加可见状态。
- 保存 run/point 失败原先吞掉 —— 改为提示用户。

未改、记入限制：见下一节。

## 上线前自查（skill-1793412248291）

- 前端能点的路径，后端都有对应接口（catalog / asin / aggregate / voc_submit_task / 三张表）。本机演示路径明确不提交、不扣点。
- 主路径与边界：隐藏 <50、最多 7、去重、失败 ASIN、畸形 LLM、未登录、github.io 禁止 demo 跳过，已测。
- 未测：真实登录后的目录拉取、真实送 VOC、真实报告汇总、静默 session、结果页（未入库）赛道卡按钮。
- 别扭处已改横幅、进度提示、live 文案、regen、手动 ASIN。
- **预览已备好，但未经 Hongyan「上线」批准，不推生产。**

## 分支与提交

本地提交：`24bb522`（接通后台与测试；另有清理 `__pycache__` 的后续提交）。此前原型提交（均未推送）：

- `058c3f8` 页面原型
- `4ae9687` 急需度/难度排序
- `88c54be` 新增功能标红 + VOC 全部展示

工作树（提交前）还包括：`product-upgrade/{app.js,index.html,auth-mode.js,selection.js,live.js,TEST_PLAN.md,TEST_REPORT.md,migrations/,server/,tests/}`，`root-finder/library.js`，`tool/index.html`，`docs/superpowers/plans/2026-11-25-product-upgrade-backend.md`。

## 服务器改动与备份

只动了 `sif-root-finder`（`/opt/sif-root-finder/backend/`），只重启该 systemd 服务。未改 voc-worker、keyword-battle-worker、其它 `/opt` 目录、`public.sel_keyword_log`。

| 项 | 路径 |
|----|------|
| 现网模块 | `/opt/sif-root-finder/backend/product_upgrade.py`（2026-11-25 19:23 CST，含 fallback 标题修复与按勾选点重生方案） |
| 现网入口补丁 | `/opt/sif-root-finder/backend/cloud_server.py`（新增 `/api/product-upgrade/*`，并加入 localhost:8777 CORS） |
| 备份 cloud_server.py（打补丁前） | `/opt/sif-root-finder/backup/product-upgrade-20261125-191650/cloud_server.py`（28874 字节，源文件时间 16:48） |
| 备份 product_upgrade.py（第二次更新前） | `/opt/sif-root-finder/backup/product-upgrade-20261125-194500/product_upgrade.py`（19943 字节，源文件时间 19:17） |
| 服务状态 | `sif-root-finder` = active；未登录探测新路由与 `/api/lanes` 均为 401 |

新路由在前端上线前用户从 github.io 走不到，但 API 主机上已经存在。

## 迁移

- 文件：`product-upgrade/migrations/20261125_product_upgrade.sql`
- 已应用到 `gblvyeyoojrgtoipnkag`，名称 `product_upgrade_tables_rls`
- 表：`product_upgrade_runs`、`product_upgrade_points`、`product_upgrade_plans`
- RLS 开启；authenticated 只能读写自己的 `user_id` 行

## 已知限制

1. **结果页（未入库）赛道卡还没有「产品升级」按钮**，入口在本分支的赛道库卡片 + 切换工具。上线后 main 的赛道库才会出现按钮。
2. **本机 localhost 一律演示**：即使浏览器里有登录态，也不会拉真实目录或提交 VOC（避免预览误消费）。正式站（github.io）登录后才走 live。
3. **E11 / C3 已登录 / F0 免费真实汇总未跑**，因为本轮没有用户 JWT。
4. **`/api/health` 未登录 401** 是原有行为。
5. **VOC「复用」按已完成任务粗匹配**（100 条 / include_variants）。若一份报告打包了多个 ASIN，摘要无法拆到单 ASIN；会整份复用，可能带进其它产品的需求。
6. 任务级失败时，进度里可能暂时用「所选第一个 ASIN + failure_reason」展示，细粒度失败依赖 VOC 任务字段。
7. 手动 ASIN 无缓存时用占位（评论数记 50 以便可见），**不**花 2 点打 `market_get_asin_profile`。
8. 演示里「打开示例报告」是对话框；登录后才跳 `../voc/report/?task=`。
9. RLS 跨用户只用了伪造 jwt sub（库中仅 1 个真实用户）。
10. 既有 `keyword_worker_lease` RLS 关闭等问题未在本次修复。

## 「上线」具体会做的事

Hongyan 在本对话亲自说「上线」之后，才应执行：

1. 先把 `proto/product-upgrade` rebase 到当前 main（至少 `be65698`，含已上线的「赛道流量趋势」），解决可能的冲突后再 merge 进 **main**。
2. **push** 到 `zeldaaiamz/zeldaaiamz1`，让 GitHub Pages 发布：
   - `https://zeldaaiamz.github.io/zeldaaiamz1/product-upgrade/`
   - 总站「切换工具」出现「产品升级」
   - **线上** root-finder 赛道库卡片出现「产品升级」按钮（深链 `../product-upgrade/?kw=&market=&lane=`）
3. 后台：`sif-root-finder` 的产品升级聚合修复已在 11-25 部署；voc-worker 已升到 0.8.10。若上线前又改了 `product_upgrade.py`，再发一次后端。前端 9fca5fb 之后的提交（含本报告对应的结果页补丁）都还只在本地分支。
4. **不会**改 etsy 项目、keyword-battle-worker、`public.sel_keyword_log`。voc-worker 与 VOC 库（`gblvyeyoojrgtoipnkag`）已在本轮修过，上线前端时不必再动，除非又有新补丁。
5. 上线后第一次用某个未缓存关键词会消耗 **2 SIF 点**；「送 VOC」走现有 `voc_submit_task`，受 **¥5/任务** 上限约束。github.io 发布后应用现有总站会话做一次冒烟（静默进页、复用报告）。

当前 **不要** 执行以上步骤。

## 本机真实模式（本次补丁，仍未上线）

本机预览增加仅限 `127.0.0.1` / `localhost` 的 `?live=1`：关闭示例、要求登录、走真实 API。github.io 会话不会带到本机，需在 `http://127.0.0.1:8777/` 用邮箱密码再登一次。CORS 已允许 `http://127.0.0.1:8777`（本轮确认 OPTIONS 204，未再改服务）。浏览器实跑步骤见 `product-upgrade/LIVE_BROWSER_TEST.md`。E11 仍须上线后在 github.io 冒烟。

## 2026-11-25 20:45 直播测试后的规则修正（未上线）

针对已登录目录「59 个 ≥50 / 隐藏 41 个（共 100）」等现场问题，已改服务端与前端，并用当天缓存重算，**未再消耗 SIF 点**：

- 只取关键词竞争榜 **前 48 名**（保持 SIF `rank` 顺序），再隐藏评论不足 50 的。赛道 10 个只在这 48 名内打「赛道前10」标记；在 48 名之外的不展示，文案会说明。
- `stain glass puzzle suncatcher`（缓存日 2026-11-25）：**前 48 中评论≥50 的 37 个，隐藏 11 个**。该赛道 10 个商品均在前 48 内（未排除）。先前被误勾的 7 个无评分/高评论商品（如 B0FB3DRWX6 等）实际在第 52–92 名，现已不出现。
- 评分字段：SIF 竞争接口用的是 `rating` 不是 `star_rating`，已映射。可见的 37 个现在全部有评分。标题/主图仍只能从 `asin_cache` 免费补全，本词命中 13/37；其余 24 个没有缓存，**不**调用 `market_get_asin_profile`（否则 2 点/ASIN）。额外花费：**0 点，¥0**。
- 自动勾选改为：先按**已知评分从低到高**，同分再按评论数从高到低；无评分的排在最后。本词建议勾选：B0H56HW5K2（3.4 / 79）以及 6 个 3.6 / 264 的商品。B0H2G93P3K 与 B0H2DKG7TG（3.6 / 217）会展示，但不在默认 7 个里（已有更低或同评分、评论更多的）。
- 已完成且已有报告的 VOC 任务可复用，**不要求实际采集达到目标 100 条**（例如 B0H1C51SR2，任务 d193603b，30 条也标「复用（报告 30 条）」）。手动添加后会再查复用；费用行在全部复用时显示不新扣采集费用。
- 手动添加的商品单独计数，即使评论 &lt;50 也展示，不再把名单虚增进「≥50」的数字。

服务备份：`/opt/sif-root-finder/backup/product-upgrade-20261125-204200/product_upgrade.py`。只重启了 `sif-root-finder`。

## 2026-11-25 直播测试 #2 失败后的修复（未上线，F0 仍为 ¥0）

现场 F0 卡在 VOC 进度页，出现「彩色玻璃拼图阳光捕捉器 · 示例任务」「已采集 520 / 700 条，已标注 380 条（示例数字）」，全部复用时不进入汇总，刷新 `view=voc` 丢失运行并闪出 28 条示例名单。

根因：`app.js` 启动即把 `PRODUCT_UPGRADE_DEMO` hydrate 进状态，并在 `liveMode` 仍为 false 时 `renderAll`；全部复用的 `finishFromReuse` 未 await；运行未写入 URL；`currentView()` 读取的是初始 URL 快照。

修复（仅 `proto/product-upgrade`，未推、未改线上 Pages，未重启服务）：

- 演示与真实路径分离：`?live=1` / 非本机从不 hydrate、从不渲染 DEMO；`demo-data.js` 仅在 demo 模式加载；真实模式先显示「正在载入真实目录…」，用 `html[data-preview=live]` 在就绪前隐藏主区，杜绝示例名单闪屏和费用条滞留。
- 全部复用：不调用 `voc_submit_task`，直接「正在根据已有报告汇总…」并进入结果。
- 运行写入 `product_upgrade_runs`，URL 带 `&run=<id>`，刷新按 status 恢复选品 / 进度 / 结果。
- 已选卡片加强样式，增加「只看已选」；无标题/主图时显示 ASIN、Amazon 链接和中性占位。
- 打开报告只走 `../voc/report/?task=<真实任务 id>`，不再弹出示例对话框。

验证（本机 `127.0.0.1:8777`，Playwright 拦截网络，mock 会话 token 为假值，**未使用真实 token，花费 0 SIF / ¥0**）：

- `node --test product-upgrade/tests/*.test.js`：4 files, 0 fail
- `python3 product-upgrade/server/test_product_upgrade.py`：19 tests OK
- `python3 product-upgrade/tests/e2e_live_mode.py`：16/16 PASS（含 grep 真实渲染路径无未守护「示例」）
- 既有演示 e2e `e2e_product_upgrade.py` 仍通过

截图目录：`/workspace/product-upgrade-preview/test/live-e2e/`（`live-e2e-01` … `live-e2e-13`，以及 `RESULTS.json`、`grep-live-paths.txt`）。

仓库内同步改了服务端降级文案（去掉「示例判断」），**只在分支源码，未部署、未重启 sif-root-finder**。仍须 Hongyan 本人「上线」后才推 main / Pages。

## 2026-11-25 21:10 直播测试 #3：汇总降级修复（未上线）

现场：选品页通过；全部复用 F0 已进入结果（run `5ad1fe35-2534-48ec-8785-d1fcfa607564`，复用 VOC 任务 `d193603b`），但 17 条 VOC 都是「模型输出无法校验…」，AI 与方案是降级占位。

根因（已复现）：豆包 `doubao-seed-2-0-mini-260428` 返回的是合法 JSON，但顶层键是 `vocNeeds` / `aiNeeds` / `productPlans`，校验只认 `points` / `plans`，于是整份作废并走降级。枚举本身已是 high/mid/low、easy/mid/hard。此外 `quotes`/`changes`/`solves` 常被写成字符串而不是数组；nginx `/` 的 `proxy_read_timeout` 为 30s，20:40 那次 POST 曾 504。sif-root-finder 日志几乎没有聚合过程（异常被吞掉）。

修复（已部署到 `/opt/sif-root-finder`，备份 `/opt/sif-root-finder/backup/product-upgrade-20261125-210815/`，只重启了 `sif-root-finder`；并为 `/api/product-upgrade/` 单独把 nginx 读超时调到 120s 后 reload）：

- 解析：去 fence、容错 JSON、把 `vocNeeds`/`aiNeeds`/`productPlans` 和中文枚举映射到严格 schema，字符串字段收成数组。
- 校验失败时用修复提示再打一次模型。
- 降级文案改为「AI 汇总失败，已按标签展示」，方案注「AI 汇总失败后的占位方案」，不再出现「示例」。前端真实模式顶栏去掉「示例」并用「重新汇总」按钮。
- 提示词明确要求顶层只能是 `{"points","plans"}`；摘要不再把 groups 的调用轨迹整包塞进 prompt。
- 日志打印 finish_reason、token 与估算费用（不含密钥）。

已用该报告的标签摘要重新汇总并写回上述 run（非降级）：17 条 VOC + 3 条 AI + 3 个成本档方案（低/中/高），urgency/ease 含高中低与易中难，needType 含改进现有与新增功能。刷新带 `&run=5ad1fe35-2534-48ec-8785-d1fcfa607564` 的结果页即可看到。

本轮模型花费（常规价，输入 ≤32K：输入 0.2 / 输出 2 元每百万 token）：

- 复现调用：7561 + 3472 token，约 ¥0.0085
- 正式重汇总：两次（首次仍需修复提示）3122+3742 与 4476+2987 token，约 ¥0.0150
- 合计约 **¥0.023**，0 SIF。未推 main / Pages。

## 2026-11-25 21:14 直播测试 #4a：仅 run 的 URL 无法恢复结果（未上线）

打开 `?live=1&run=5ad1fe35-…&view=results`（不带 kw/market/lane）会落到选品页，并报「载入商品目录失败：关键词或站点不正确」，h1 为空。

根因：`boot()` 先调 `loadLiveCatalog()`（从 URL 取关键词），失败就进 catch，根本不会 `restoreRun`。

修复：先按 run 记录恢复；status=done 或 VOC 进度时不请求目录；选品阶段才用 run 上的 keyword/market/lane 拉目录。应用写出的 URL 仅凭 run id 即可恢复；用户自建改进点和重新生成的方案会一并还原。本地 commit，未推、未改服务。


## 2026-11-25～11-26 真实浏览器：F0、4a、F1 → 标注修复 → F1b → F1c

### 测试流程（按时间）

1. **单元 / 服务端 / mock e2e**：选品规则、聚合 schema、降级、失败 ASIN、登录豁免；Playwright 拦截网络，假会话，0 花费。演示 e2e 与 live mock e2e 都通过。
2. **真实浏览器 F0**：全部复用已有报告进结果；第一次汇总曾降级，修复解析后再汇总成功（run `5ad1fe35`）。
3. **4a**：只带 `run=` 的结果 URL 先会报目录错误，已改为先恢复运行、有结果时不再拉目录。
4. **F1（付费，11-25 21:19）**：提交 7 个 ASIN，VOC 任务 `d19cb635`。6 个商品已采到评论，但整单因标注格式失败（评论 99「产品使用对象」标签超 8 字）变成失败，产品升级没有汇总。
5. **VOC 标注修复（0.8.9，11-26 10:28 获准）**：不合规标签先自动修正，修不了的单条跳过，不再整单失败。跳过条数写进 `sample_summary`。
6. **F1b（11-26 10:41）**：不到 25 秒再次失败，页面上还是旧错误，也没显示任务编号。原因是 `voc_submit_task` 把新提交重新挂到已经失败的 `d19cb635`，工人没有重新处理。当时 **¥0** 新扣费。
7. **RPC / 前端修复**：可恢复的失败任务改为重新入队（有评论就从标注继续，不必重采）；产品升级不再挂到失败任务；费用估算按复用/重标；页面显示 VOC 任务编号。
8. **F1c（11-26 10:52 提交）**：同一任务被正当恢复，600 条全部标注完成（跳过 0）。旅程接口 90 秒被客户端切断，结果未知，报告卡住约 50 分钟。0.8.10 加长超时，并在未知结果时写出「旅程失败」留底、**不再第二次付费调用**，让报告可以写完。11:49 任务完成。浏览器测试中断，汇总由后台补触发一次，非降级。
9. **F1c 结果页目视检查（11:56 左右）**：赛道信息、筛选（全部 13 / VOC 10 / AI 3 / 新增功能 4）、红行、排序、三档方案、报告链接均通过。缺任务编号和逐 ASIN 徽章，随后已补。旅程区显示「本次未生成」，不是坏掉的空白。已删除 run `5ad1fe35` 上的测试点「测试点-可删除」（只这一行）。

### 检查表

| 检查 | 结果 | 说明 |
|------|------|------|
| 单元测试 `node --test product-upgrade/tests/*.test.js` | **通过** | 7 个文件，0 fail（auth-mode、extract-summaries、relabel、restore-boot、reuse、selection、voc-outcome） |
| 服务端 `pytest product-upgrade/server/test_product_upgrade.py` | **通过** | 30 tests |
| mock live e2e `e2e_live_mode.py` | **通过** | 26/26，含：任务完成后自动汇总、结果页任务编号与逐 ASIN 徽章、真实模式不渲染「示例」、降级条在成功时隐藏 |
| 演示 e2e `e2e_product_upgrade.py` | **通过** | E11（github.io 真实会话）仍未跑，标记为未实测 |
| F0 选品 / 复用进结果 | **通过** | run `5ad1fe35`，复用 `d193603b` |
| F0 第一次真实汇总 | **曾失败（降级）** | 已修解析并重汇总，非降级 |
| 4a 只带 run 的 URL | **曾失败，已修复** | 现可恢复结果，不必带关键词 |
| F1 整单失败 | **失败（已归档）** | 标注格式整单失败，见下「缺陷」 |
| F1b 再次提交 | **失败（已归档）** | 挂到旧失败任务，见下「缺陷」 |
| F1c 标注 600/600，跳过 0 | **通过** | 含原先失败的 B0GYS3SRWS |
| F1c 报告生成 | **通过（补丁后）** | 11:49 Asia/Shanghai 完成；旅程未生成但报告可看 |
| F1c 结果页目视：赛道、筛选、红行、排序、方案、报告链接 | **通过** | 截图 `test/f1c/results-fullpage.png`、`report.png` |
| F1c 结果页任务编号与逐 ASIN 状态 | **当时失败，已修复** | 现结果页显示任务链接，以及「已出报告 / 0 条」等徽章（可折叠） |
| 真实模式不出现「示例」 | **通过** | 「AI 汇总失败」只在降级条（成功时隐藏）；对话框和演示横幅在 live 下清掉「示例」 |
| 旅程区是否坏掉 | **通过（无需改文案）** | 显示「本次未生成」，不是错乱排版 |
| 删除 5ad1fe35 的「测试点-可删除」 | **已做** | 只删这一行，其余 20 条改进点保留 |
| 浏览器里看到「完成→自动汇总」 | **未在真实 F1c 观察到** | 只在 mock e2e `mixed_auto_aggregates_on_complete` 覆盖（aggregate 调用 1 次后进入结果） |

### 发现并修好的缺陷（白话根因）

| 问题 | 根因（白话） | 修复 |
|------|--------------|------|
| F0 进度页冒出示例任务和假数字 | 真实模式启动时先灌了演示数据 | 演示与真实彻底分开，真实模式不加载 `demo-data.js` |
| F0 全部复用卡在进度页 | 复用汇总没有等它做完 | 直接按旧报告汇总，不提交新 VOC |
| 刷新丢失运行 / 4a 只带 run 打不开结果 | 没把 run 写进地址，恢复时又先去拉目录 | URL 带 run；先恢复运行，有结果就不再拉目录 |
| 第一次真实汇总整份变成「降级占位」 | 模型返回的键名是 `vocNeeds` 等，程序只认 `points`/`plans`；nginx 读超时 30 秒曾 504 | 兼容键名并校验失败后重试一次；`/api/product-upgrade/` 超时调到 120 秒 |
| F1 整单失败 | 一条评论的标签超过 8 个字，程序把整单打成失败 | voc-worker 0.8.9：先修正标签，不行就跳过该条 |
| F1b 一提交就显示旧失败 | 提交接口把新单重新接到已经失败的旧任务，工人不会再做 | 可恢复的失败单重新入队；前端也不再挂到失败任务 |
| F1c 报告卡在「调用结果未知」 | 旅程请求 90 秒被切断，结果只有「网络失败」，程序既不敢重扣，也不会写报告 | voc-worker 0.8.10：新调用等到 5 分钟；已记录的未知结果不再第二下付费，写「旅程失败」后继续出 HTML 报告 |
| F1c 结果页看不到任务编号和每个 ASIN 的状态 | 结果卡只有一句总述，任务编号和徽章只画在进度页 | 结果页同样展示任务链接和可折叠的逐 ASIN 状态 |

### 服务端改动与备份

| 位置 | 做了什么 | 备份 / 说明 |
|------|----------|-------------|
| sif-root-finder `product_upgrade.py` | 目录过滤、聚合解析与重试、降级文案去掉「示例」 | `/opt/sif-root-finder/backup/product-upgrade-20261125-204200/`、`.../product-upgrade-20261125-210815/`；只重启 `sif-root-finder` |
| nginx | `/api/product-upgrade/` 读超时 30s → 120s 后 reload | 只动这一条路径，避免汇总 504 |
| voc-worker 0.8.9 | 标注修正与跳过，不再因单条格式整单失败 | `/opt/voc-worker-releases/20261126-labeling-0.8.9/backup`；确认无其他进行中任务后只 `pm2 restart voc-worker` |
| voc-worker 0.8.10 | 旅程超时 5 分钟；未知结果不重扣、允许出报告 | `/opt/voc-worker-releases/20261126-journey-timeout-0.8.10/backup`；同样只重启 voc-worker。keyword-battle-worker 未动 |
| VOC 库 `gblvyeyoojrgtoipnkag` | `voc_tasks.failed_asins` 列；`voc_submit_task` 对可恢复的失败任务重新入队 | 未改 `oiymgpargbesvcfxyksj` |
| 产品升级前端 | 到本报告对应提交为止，均在 `proto/product-upgrade` 本地提交，**未 push** | 含 9fca5fb 跳过条数、d0f5aca 不挂失败任务、以及结果页任务编号/徽章 |

### 真实花费（Asia/Shanghai）

任务 `d19cb635`（¥5 上限，已用 = 已结算实际费用 + 未知预占）：

| 项目 | 金额 |
|------|------|
| 采集（7 页） | ¥2.69 |
| 标注 | ¥0.90 |
| 归集 / 分组 | ¥0.17 |
| 旅程 | 预占 ¥0.85，状态 unknown，**没有写成 0，也没有再打第二次** |
| 计入上限合计 | ¥4.615，剩余 ¥0.385 |
| 产品升级汇总（豆包 mini，不占 VOC 上限） | F1c 一次 ¥0.013817；连同 F0 重汇总，聚合调用合计约 **¥0.04** |

F1b 当时没有新的 VOC 扣费。目录未再消耗 SIF 点。

### 已知限制

1. 37 个可见商品里，24 个没有标题/主图：只用免费缓存补全，避免按 ASIN 再花 2 点。
2. B0H56HW5K2 评论接口不足一页（0 条），已在结果里标出，不进入有效汇总商品。
3. 本单旅程没有生成；报告旅程区明确写「本次未生成」，改进点仍来自标注和分组。
4. **任务完成后的自动汇总，真实 F1c 没有在浏览器里看到**（当时中断，后来手动调了一次后台）。mock e2e 覆盖了「完成 → 自动汇总 → 结果页」。
5. 旅程那笔 ¥0.85 仍是 unknown，不算已证明扣款，也不准擅自改成 0。
6. 前端仍未 rebase / 未 push；「切换工具」和赛道卡按钮只在本分支，线上 main 还没有。
7. github.io 发布后的会话复用冒烟（E11）还没跑。

### 上线前清单（尚未执行，需 Hongyan 明确说「上线」）

- [ ] 把 `proto/product-upgrade` rebase 到当前 main，解决冲突
- [ ] merge / push `zeldaaiamz1` main（本轮 voc/ 前端没有文案改动；若以后有，一并带上）
- [ ] 确认总站「切换工具」出现「产品升级」，root-finder 赛道卡出现「产品升级」按钮
- [ ] 如尚未包含：发布 9fca5fb 之后的前端；后端聚合修复已在 11-25 部署，一般不必再发，除非又改了 `product_upgrade.py`
- [ ] 上线后在 github.io 用现有总站会话做一次冒烟：静默进页、复用已有报告、打开结果

当前 **不要** 执行以上步骤。

截图：`/workspace/product-upgrade-preview/test/f1/`、`f1b/`、`f1c/`、`live-e2e/`（含修复后的 `live-e2e-10-mixed-results.png`）。
