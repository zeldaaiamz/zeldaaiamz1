# 产品升级 · 本机真实登录测试脚本（未上线）

给电脑操作代理用。不要推 main、不要发 GitHub Pages、不要从浏览器配置里复制 token/cookie。

截图一律存：`/workspace/product-upgrade-preview/test/live/`（目录已建好）。每一步成功或失败都截图，文件名用下面的名字。花费记在同目录 `live-spend.txt`。

前提：
- 本机静态站已开：`http://127.0.0.1:8777/`（工作树 `/workspace/wt-product-upgrade`）。
- github.io 上的产品升级页**还没有**，不要去那里找这个新页。
- github.io 的登录态**不会**带到 `127.0.0.1`，所以本机几乎肯定要再登一次（用邮箱密码即可，不必 OAuth 跳转）。
- 本机 root-finder 赛道库默认不连云端 API，不要指望在 `127.0.0.1:8777/root-finder/` 里看到真实赛道。请用已经登录的 **github.io 赛道库** 选词，再到本机 `?live=1` 页面测试。

---

## 起始地址

先打开（无会话时应跳到本机登录页并带上 `returnTo`）：

```
http://127.0.0.1:8777/product-upgrade/?live=1&kw=stain%20glass%20puzzle%20suncatcher&market=US&lane=2e14d6a36a08021128a6f819110444ed
```

这是一条已知真实赛道。若目录加载失败或赛道已不在库中，按第 3 步换成另一条。

期望跳转（若尚未在本机登录）：

```
http://127.0.0.1:8777/?returnTo=%2Fproduct-upgrade%2F%3Flive%3D1%26kw%3Dstain%20glass%20puzzle%20suncatcher%26market%3DUS%26lane%3D2e14d6a36a08021128a6f819110444ed
```

（query 编码形式可能略有不同，但必须是本机根登录页，且 `returnTo` 含 `/product-upgrade/` 和 `live=1`。）

---

## 步骤

### 1. 本机登录（如已跳到登录页）

1. 确认地址是 `http://127.0.0.1:8777/?returnTo=...`，页面有「登录你的工作台」，并可能出现「这是本机预览登录…」说明。
2. 截图：`live-01-login.png`
3. 用邮箱 `lvhongyan@88.com` 和该账号已有密码，点「登录」。不要截密码，不要复制 localStorage 或 cookie。
4. 登录成功后应自动回到第 1 段的产品升级地址（仍带 `live=1`）。若停在工作台，再手动打开起始地址。
5. 截图：`live-01b-after-login.png`

若第 1 步打开起始地址后**没有**出现登录页、直接进入产品升级：看顶栏。若是绿色「示例数据」且有「选产品 / VOC 进行中 / 结果已出」，说明没带上 `live=1`，停止并记下 URL。若顶栏是「本机真实模式」，则本机已有会话，登录可跳过，仍截 `live-01b-after-login.png`。

### 2. 已登录进入与目录（兼测已登录 `/api/lanes` 的数据来源）

1. 页面应无示例切换按钮；顶栏为「本机真实模式」。不应再看到「本机预览不会提交 VOC」。
2. 应开始载入真实目录。第一次请求该关键词当天可能消耗 **2 SIF 点**；同一词当天刷新应为缓存、0 点。
3. 看到商品卡（评论 ≥50）、赛道前 10 标记、默认勾选不超过 7 个、底部有费用估算后，截图：`live-03-entry-pick.png`
4. 若载入失败，截下错误文案：`live-03-catalog-error.png`，然后做第 3 步换词；不要送 VOC。

在另一标签打开已登录的线上赛道库（只读、用来核对/换词，不要改线上代码）：

```
https://zeldaaiamz.github.io/zeldaaiamz1/root-finder/library.html
```

应能看到真实赛道列表（这也能间接证明该账号登录后 lanes 接口可用）。截图：`live-02-github-library.png`

### 3. 如需换一条真实赛道

仅当第 2 步目录失败，或第 5 步找不到可复用 VOC 时：

1. 在线上赛道库选一条仍在的赛道，记下 keyword、market、卡片深链里的 `lane`（本分支才有「产品升级」按钮；**线上 main 可能还没有这个按钮**）。没有按钮时，从卡片标题拷贝关键词，market 多为 US；`lane` 可用浏览器里该卡片的 `data-id`（赛道 `article.lane` 的 `data-id`），不要复制 authorization 头或 token。
2. 打开：

```
http://127.0.0.1:8777/product-upgrade/?live=1&kw=<keyword>&market=<market>&lane=<laneId>
```

3. 截图：`live-03b-alt-lane.png`

### 4. 准备 F0（免费汇总，优先复用已完成 VOC）

F0 目标：不新提交 VOC 任务，用已有完成报告做一次真实聚合。允许为载入目录已花的 2 点，但 **F0 不得点成新的 VOC 收费任务**。

1. 新标签打开（github.io，已登录）：

```
https://zeldaaiamz.github.io/zeldaaiamz1/voc/
```

2. 找状态为「完成」、评论数 100、范围 include_variants（或含变体）的任务，记下任务名、ASIN 列表。截图：`live-04-voc-history.png`（如有多条，选最近一条完成且带报告的）。
3. 回到本机产品升级选品页，看默认勾选里有没有黄色「复用」标记。
   - 若有：只保留带「复用」的（至少 1 个，最多 7 个），去掉未复用的勾选。截图：`live-05-f0-reuse-ticked.png`
   - 若没有：用第 4.2 步记下的 ASIN，在「手动添加 ASIN」里逐个加入（不应再消耗 SIF profile 点）。加入后勾选这些、去掉其它。费用区应写成可复用、预计不新扣采集费用。截图：`live-05-f0-manual-reuse.png`
4. 若完全找不到已完成报告、也无法勾出「复用」：截图 `live-05-f0-blocked.png`，在 `live-spend.txt` 写明「F0 无法进行，F1 按计划不跑」。**到此结束，不要送新的 VOC。**

### 5. 跑 F0

1. 确认费用文案是复用、不新扣采集费用（或等价表述），再点「送 VOC」。
2. 不应出现「本机预览不会向 VOC 提交」。应进入真实进度，或因全部复用直接进入汇总/结果。截图：`live-06-f0-progress.png`
3. 等到结果页（改进点 + 3 个方案）。失败 ASIN 应标出并跳过。截图：`live-07-f0-results.png`
4. 核对：需求按急需度高→低、同等时难度易→难；「新增功能」为红底；筛选「全部 / VOC / AI / 新增功能」能过滤。截图：`live-08-sort-red-filters.png`
5. 点「+ 我的观察」，填标题、类型（可选新增功能）、急需度、难度、依据，保存。刷新页面（保留同一 `live=1` URL 或结果视图），该观察还在。截图：`live-09-add-point.png`
6. 勾选若干点，点「重新生成方案」，方案应更新。截图：`live-10-regen.png`
7. 点「打开报告」，应进入真实 VOC 报告（`../voc/report/?task=...`），不是示例对话框。截图：`live-11-report-link.png`
8. 把 F0 实际花费写入 `live-spend.txt`（SIF 点、VOC 金额、是否只复用、关键词、任务名）。F0 通过的标准：结果页有真实需求点（不是「示例任务已完成」那种演示口吻），且没有新建收费 VOC 任务。

### 6. F1（仅当 F0 已通过）

只跑 **一轮**：最多 7 个商品，100 条/ASIN，include_variants，预估费用必须 **≤¥5**。目录若已在 F0 缓存，不应再扣 2 点。

1. 回到选品（可用顶栏或把 URL 的 `view` 改为 `pick`，保留 `live=1` 与 kw/market/lane）。
2. 勾 7 个，尽量包含未标「复用」的商品，使这次会新提交 VOC。看底部估算，须 ≤¥5（约 ¥3.8–4.1 若 7 个全新采）。若估算 >¥5，减少未复用数量。截图：`live-12-f1-cost.png`
3. 点「送 VOC」。记下任务名（应为「产品升级·&lt;关键词&gt;」）。截图：`live-13-f1-progress.png`（尽量拍到排队中 / 抓评论 / 标注中 / 生成报告 / 完成或失败中的至少两个状态）。
4. 完成后截结果：`live-14-f1-results.png`。若失败，截失败原因，不要重试第二轮付费。
5. 把 F1 实际花费补进 `live-spend.txt`。

### 7. 已登录 `/api/lanes` 观察（不要用控制台贴 token）

不要在开发者工具里复制 Authorization 或 cookie。只需确认：

- 步骤 2 的线上赛道库能列出真实赛道（已登录用户可见 lanes）。
- 若本机产品升级用 `lane=` 深链成功标出「赛道前10」，说明服务端已按该 lane 读到赛道商品。截图已覆盖则不必另拍。

### 8. 收尾

1. 检查 `/workspace/product-upgrade-preview/test/live/` 文件是否齐全，`live-spend.txt` 有关键词、是否复用、SIF 点、VOC 金额、失败原因（如有）。
2. 不要点击任何「上线」、不要往 GitHub 推送、不要改线上仓库文件。

---

## E11（上线后才做的冒烟，本次不要做）

本机无法验证「静默复用 github.io 会话」：会话存在 github.io 的 localStorage，与 `127.0.0.1` 隔离。

上线并发布 Pages 之后，用已经登录总站的同一浏览器打开：

```
https://zeldaaiamz.github.io/zeldaaiamz1/product-upgrade/?kw=stain%20glass%20puzzle%20suncatcher&market=US&lane=2e14d6a36a08021128a6f819110444ed
```

期望：不再出现登录表，不出现示例数据横幅，直接进入选品并拉目录。若未登录则跳到 `https://zeldaaiamz.github.io/zeldaaiamz1/?returnTo=...`。截图可存 `e2e-silent-session.png`。现在不要发布、也不要做这一步。
