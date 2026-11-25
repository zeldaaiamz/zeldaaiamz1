# 本机 live=1（短计划）

- 仅 127.0.0.1/localhost 识别 `?live=1`：不跳过登录、不显示示例横幅、走真实 Supabase + catalog/aggregate。
- github.io 上 `live=1`/`demo=1` 都不能跳过登录。
- 无会话时跳到本机根登录页 `/?returnTo=`（保留 live=1 与深链参数）。登录用 signInWithPassword。
- 本机赛道库按钮在 localhost 时给深链加上 live=1。
- CORS：若 8777 已在允许列表则不改服务；否则备份后只重启 sif-root-finder。
- 写 LIVE_BROWSER_TEST.md 给浏览器代理；不上线、不推 main。
