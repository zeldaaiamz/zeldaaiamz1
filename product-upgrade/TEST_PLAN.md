# 产品升级 · 测试计划

范围：接通后台后的选择规则、接口、RLS、浏览器主路径。除「至多一轮真实付费」外全部用 mock / fixture。不上线、不推 main。

证据目录：`/workspace/product-upgrade-preview/test/`。结论写入 `TEST_REPORT.md`（每条通过/失败、截图、花费、限制）。

## A. 前端规则单测（`tests/selection.test.js`）

| ID | 用例 | 期望 |
|----|------|------|
| A1 | 评论 <50 的商品 | 不出现在可见列表；计入 hiddenBelow50 |
| A2 | 评论 =50 | 可见 |
| A3 | 评论缺失 | 不出现在可见列表 |
| A4 | 自动勾选 | 先按评论数降序，同评论数按评分升序（无评分当 99），取 7 个 |
| A5 | 可见不足 7 个 | 全勾，不超过可见数 |
| A6 | 最多 7 个 | 第 8 个勾选被拒绝 |
| A7 | 手动 ASIN | 合法 10 位加入列表；已存在则去重不重复勾选 |
| A8 | 非法 ASIN | 拒绝（长度/字符） |
| A9 | 赛道 10 标记 | fromLane 为 true，但不改变自动勾选规则 |
| A10 | 改进点排序 | 急需度 高>中>低，同档难度 易>中>难；类型不参与排序 |
| A11 | 筛选 | 全部 / VOC / AI / 新增功能 过滤正确，序号保持全局名次 |
| A12 | 去重商品 | 同一 ASIN 只保留一条（赛道与 top48 合并） |

## B. 后端单测（`server/test_product_upgrade.py`）

| ID | 用例 | 期望 |
|----|------|------|
| B1 | 无 JWT / 空 token / 伪造 token | 401，SIF 与 LLM 调用次数为 0 |
| B2 | 首次 catalog | 调用 `market_get_keyword_competition` 恰好 1 次（2 点） |
| B3 | 同关键词+站点+北京日再请求 | cacheHit=true，SIF 次数 0 |
| B4 | 换日期或换词 | 再次调用 SIF |
| B5 | 返回商品 | 不含 <50 评论；含图片/价格/评论/评分/上架日（有则带上） |
| B6 | lane 的 10 个 ASIN | 标记 fromLane；即使不在 top48 里，评论 ≥50 也要出现 |
| B7 | 建议勾选 | 与 A4 一致，最多 7 |
| B8 | 手动 ASIN 无缓存 | 不调用 asin_profile，返回占位 |
| B9 | 聚合 schema 合法 | 得到全部 VOC 点（可 >3）+ 恰好 3 条 AI 点 + 3 个成本升序方案；字段含 source、needType、urgency、ease、basis、quotes |
| B10 | LLM 非 JSON / 缺字段 / 非法枚举 | fallback，不抛 500；标记 degraded |
| B11 | failedAsins | 不进入汇总输入，响应中 flagged |
| B12 | 请求体含 raw reviews | 拒绝或剥离，不得送给模型 |
| B13 | 旧接口回归（部署后） | `/api/health` 200；未登录 `/api/lanes` 401 |

## C. 接口集成

| ID | 用例 | 期望 |
|----|------|------|
| C1 | 本地/试运行：带有效 JWT 的 catalog（mock SIF） | 200，结构符合 B5–B7 |
| C2 | 部署后：无 JWT 打生产新路由 | 401 |
| C3 | 部署后：`/api/health`、登录后 `/api/lanes` | 仍可用 |
| C4 | aggregate 用 fixture 摘要 | 得到点与方案，无真实 LLM 也可在单测层验证；集成层可用 mock LLM |

## D. Supabase RLS

| ID | 用例 | 期望 |
|----|------|------|
| D1 | 用户 A 插入 run/point/plan | 成功 |
| D2 | 用户 B 读取 A 的行 | 0 行，不能更新/删除 |
| D3 | 用户 A 更新自己的 point（类型/急需度） | 成功；不能把 user_id 改成 B |
| D4 | anon 角色 | 不能读写这些表 |
| D5 | 项目 | 表只出现在 `gblvyeyoojrgtoipnkag`，etsy 项目无这些表 |

## E. 浏览器 e2e（mock 数据源；截图存 preview/test/）

| ID | 流程 | 截图 |
|----|------|------|
| E1 | 赛道深链进入 `?kw=&market=US&lane=` | `e2e-entry-deeplink.png` |
| E2 | 选品页：隐藏 <50、赛道标记、默认 7、费用估算 | `e2e-pick.png` |
| E3 | 送 VOC（mock 提交）进入进度 | `e2e-submit-progress.png` |
| E4 | 进度各阶段 pill，含失败 ASIN 标记 | `e2e-progress-failed.png` |
| E5 | 结果页：排序、新增功能标红、报告链接 | `e2e-results.png` |
| E6 | 筛选 全部/VOC/AI/新增功能 | `e2e-filters.png` |
| E7 | + 观察（含类型/急需度/难度），刷新后仍在 | `e2e-add-point-persist.png` |
| E8 | 重新生成方案（勾选变化后） | `e2e-regen-plans.png` |
| E9 | 结果页 390px | `e2e-results-390.png` |
| E10 | 未登录访问（模拟 github.io 主机名）跳转 `?returnTo=` | `e2e-logged-out-redirect.png` |
| E11 | 已有 session 时静默进入，不出现登录表单 | `e2e-silent-session.png` |
| E12 | github.io 主机名下 `?demo=1` 不得跳过登录 | `e2e-demo-no-bypass.png` |

## F. 真实付费（至多一轮，可选）

| ID | 用例 | 限制 |
|----|------|------|
| F0 | 优先：复用桶里已完成 VOC 报告，只跑免费汇总 | 0 点、¥0 |
| F1 | 若 F0 不足再跑一轮：1 次 SIF 2 点 + 1 次 VOC（≤7 ASIN、100 条、include_variants，≤¥5） | 必须写入实际花费；失败也记录 |

## 通过标准

- A–D 全过；E 每条有截图且无控制台 JS 报错（图片 CDN 网络失败除外）。
- 不出现密钥；不改 etsy 项目；不重启 voc-worker。
- F 不是上线门槛：有 F0 即可证明汇总链路。
