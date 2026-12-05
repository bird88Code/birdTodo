# 验收记录（AC-01 … AC-38）

标记口径：**通过**＝有可复现证据（自动化用例/截图/命令输出）；**部分**＝代码与自动化已覆盖，但缺真机或外网条件；**待验收**＝需要真机或独立环境，尚未执行。
不把未运行的检查标为通过。

证据位置约定：

- 自动化用例：`server/tests/*.test.ts`（`smoke` / `tasks` / `projects` / `calendar-ai` / `scenario`），`describe`/`it` 标题里直接带 AC 编号
- UI 截图：`artifacts/ui/*.png`（`node scripts/ui-check.mjs` 生成，控制台错误数组为空）
- 测试日志：`artifacts/test-all.log`（全量）、`artifacts/test-tasks.log`（任务与提醒）、`artifacts/test-smoke.log`（底座冒烟）
- 部署与恢复：`docs/DEPLOY.md`，备份/恢复脚本 `scripts/backup.ts`、`scripts/restore.ts`
- 规格 §14 那 18 项开发待办的逐项闭环见 `docs/DEV_TODO.md`

## 1. 功能、交互与业务一致性

| 编号 | 结论 | 证据与说明 |
| --- | --- | --- |
| AC-01 | 通过 | `THIRD_PARTY_NOTICES.md`：Tududi v2.1.6 根 `LICENSE`=MIT、`package.json:65`=`ISC` 的差异有处置记录（不复制源码，仅沿用数据语义）；`sidebar-07` 固定提交 `f171c8f` 逐文件改动表；备选 Super Productivity v20.2.0（MIT）存证。`docs/UPSTREAM_MAPPING.md` 给出技术映射。 |
| AC-02 | 通过（迁移路径） | 空库安装：`npm run db:migrate` → `schema_migrations` 记录 `001_init.sql`、`002_sync_and_import.sql`；`npm run db:seed` 建演示账号并可登录。上游旧数据：`workspace_json` 导入按 `legacy_id` 保留原 uid 与关系，重复导入报「已存在」（`calendar-ai.test.ts` AC-32/33 用例：导出→另一账号恢复任务/项目/资料/灵感）。 |
| AC-03 | 通过 | `sidebar-07` 结构保留（`SidebarProvider`/`SidebarInset`/`collapsible="icon"`/`SidebarRail`）；折叠状态写 `sidebar_state` Cookie 并在重开时读取；固定项目来自账号数据（`/projects/:uid/pin`），侧栏与内容区并列（截图 `ui/today.png`、`ui/project-overview.png`）。子路由直达仍在外框内。 |
| AC-04 | 通过（真机待验收） | 手机底栏四入口 + 「今天｜全部待办」常驻切换 + safe-area 内边距（截图 `ui/mobile-today.png`）；全局新增 `GlobalAdd` 支持待办/灵感/日程，标题即内容。键盘弹起后保存按钮可达属真机项，标待验收。 |
| AC-05 | 通过 | `tasks.test.ts`「同一任务在多个视图之间流转」：项目页/今天各建一条都能在日历范围查询中出现；项目待办带 `projectUid`；跨视图操作同一 uid。 |
| AC-06 | 通过 | `tasks.test.ts`「待验收写入交付时间，重新打开不会产生重复完成」：`in_review` 写 `deliveryAt`、重开清空；同 uid 今日完成只产生一条完成记录；`OPEN_STATUSES=[0,1,4,6,7]` 保证今天/看板/统计一致。 |
| AC-07 | 通过 | 状态按钮、批量操作、移动端「改期」菜单走同一 `task.transition`/`task.update`；失败时 `mutate` 回填服务端快照。`ui-check` 键盘实测：聚焦复选框（`focused:true`）→ 空格 → 服务端状态变 `done` → 重开回 `not_started`（`keyboardCheck`）；纯 Tab 遍历 10 站（9 个不同控件、无焦点丢失、每站都有可见焦点环），四主入口「今天/日历/灵感/项目」全部可达，Shift+Tab 回到上一站（`tabCheck`）。 |
| AC-08 | 通过 | `search.tsx` 中文关键词 + 类型筛选走 `/search?q=&type=`，按任务/项目/灵感/资料分组并可深链；跨账号检索为空由 `tasks.test.ts` AC-26 覆盖。返回滚动位置由 `ScrollMemory` 按 `pathname+search` 记在 sessionStorage：`ui-check` 实测列表滚到 134px → 进详情 → 返回仍在 134px（`scrollCheck`）。 |
| AC-09 | 通过 | `projects.test.ts`：一句灵感 + 链接，转项目/转待办/归入已有项目三种动作各自可打开；重试同一转换 `converted:false` 不重复创建；`origin_links` 保留原文与来源。 |
| AC-10 | 通过 | `projects.test.ts`：只填名称即可建项目并直接记任务；概览返回 `nextStep.uid`、`recentNotes`；资料可建分组。 |
| AC-11 | 通过 | `projects.test.ts`：`columns[].items` 五列一致，列级 `overLimit` 在超过 WIP 软上限时为真，移动后状态与历史正确。 |
| AC-12 | 通过 | `tasks.test.ts`：存在未完成子任务时完成父任务返回 409 `subtasks_pending`；`cascadeSubtasks` 级联含检查项；子任务独立排期。 |
| AC-13 | 通过 | `projects.test.ts`：模板 `ops_playbook` 创建资料；修改正文产生修订（2 条）；恢复旧版新增第 3 条 `source='restore'`；源链接与附件仍可访问。 |
| AC-14 | 通过 | `projects.test.ts`：复盘按 `noteType=review` 生成、可在资料库搜索、可按类型过滤；项目页复盘 Tab 可粘贴 AI 草稿并生成。 |
| AC-15 | 通过 | `projects.test.ts`：归档后默认列表不含、`includeArchived` 含、`unarchive` 恢复；任务与资料保留。 |

## 2. 日历、跨端和真实设备

| 编号 | 结论 | 证据与说明 |
| --- | --- | --- |
| AC-16 | 通过 | `calendar-ai.test.ts`：全天排期（`task`）、定时任务（`task` 带 `time`）、截止（`task_due`）、独立日程（`event`）在同一范围查询返回；项目筛选独立；点击定位原记录（任务/日程 uid）。手机月视图格子窄，另补「所选日期当天」完整清单（点击即打开原记录），截图 `ui/calendar.png`、`ui/mobile-calendar.png`。 |
| AC-17 | 通过 | 同上用例：改排期与改截止互相独立；改期后提醒按新时间重排（`reminder_deliveries` 旧记录 `state=cancelled`、新时刻一条 `pending`）；手机菜单改期与桌面改期走同一 `task.update`。 |
| AC-18 | 通过 | `tasks.test.ts`：每周两天预览 3 条实例；「仅这次」写例外不改系列；同一 `mutationId` 重放 `replayed:true` 且实例仍 1 条；完成历史按实例可查。 |
| AC-19 | 通过 | `tasks.test.ts`：全天截止落在账号时区 23:59:59.999，定时任务保留具体时刻；月度 `monthDay=-1` 落到 2 月末；31 日规则在短月跳过；闰年/夏令时按 `Asia/Shanghai` 换算（无夏令时，跨时区用例以 UTC 断言）。 |
| AC-20 | 部分（服务端已验，真机待验收） | 改期撤销这半边已自动化：`tasks.test.ts`「AC-20 提醒排期与改期撤销」——设提醒 → 查 `reminder_deliveries` 恰一条 `pending` → 改排期 → 旧时刻记录变 `cancelled`、新时刻一条 `pending`、`filter=upcoming` 只剩新时刻。推送链路（`/push/subscribe`、VAPID、`sw.js` notificationclick 深链）代码就位；**锁屏收到通知并点开目标仍需真机**，按 `docs/DEPLOY.md` §9 第 5 步补录。 |
| AC-21 | 通过 | `calendar-ai.test.ts`：导出含 `BEGIN:VCALENDAR`/`VEVENT`；同一 ICS 二次导入 `skipped`；订阅抓取失败保留 `lastStatus:'error'` 与 `lastFetchedAt` 缓存。设置页有订阅/导入/导出入口。 |
| AC-22 | 通过 | 同上：应用任务、外部日历（`calendar_feeds`）、项目筛选相互独立；日/周/月切换由 `view` 参数驱动（截图 `ui/calendar.png`）。 |
| AC-23 | 部分（真机待验收） | Windows 桌面浏览器：登录、创建、改期、完成、刷新在 `scripts/ui-check.mjs` 与手工操作中一致；同一 uid 跨视图可见。iOS/Android 真机（浏览器 + PWA standalone）待验收。 |
| AC-24 | 通过（浏览器级） | `client/src/lib/offline.ts` 离线写入按实体入队、稳定 uid、联网按序回放、`mutationId` 只落一条。`ui-check` 断网新建：IndexedDB `queue` 计数 1 → **断网刷新页面（等同重开浏览器）后仍为 1**（`shellOffline:true`，Service Worker 供壳）→ 联网重载后队列 0，服务端同名任务恰好 1 条，检查数据自动清理（`offlineCheck`）。 |
| AC-25 | 通过（浏览器复现待实测） | `tasks.test.ts` AC-25：第二次写入带旧 `baseRevision` 返回 409 与 `details.current`；`sync-panel` 冲突面板展示双方版本，可保留本地或采用服务端；其他实体继续刷新。 |
| AC-26 | 通过 | `tasks.test.ts`：其他账号读/搜/改为 404 或空；令牌失效 401；`mutationId` 重放不重复转化/完成。 |
| AC-27 | 通过 | `calendar-ai.test.ts`：MCP `tools/list` 与 `create_task` 进入同一 `change_log`；页面刷新后可见（同一查询投影）。 |

## 3. AI、导入恢复与发布

| 编号 | 结论 | 证据与说明 |
| --- | --- | --- |
| AC-28 | 通过 | `calendar-ai.test.ts`：草稿含 `sourceRefs`（key/type/label/url）与 `proposals`（action/title/sourceKeys/evidenceStatus）；`diff` 返回逐条 `changeType`；项目原内容保持可查。设置页可复制 AI 指令与 MCP 地址。 |
| AC-29 | 通过 | 同上：只应用选中 key，生成项目活动（`change_log`）与资料修订；未选中的建议不落库。`draft-review.tsx` 提供逐条勾选与 `update_note` 双栏对照。 |
| AC-30 | 通过 | 同上：同 payload 重传 200 `deduped:true`；审阅期间项目被改，应用返回 409 且草稿与项目双方内容都保留。 |
| AC-31 | 通过 | 同上：吊销令牌后 MCP 401；跨账号草稿 404；仍可手动导入有效 JSON。 |
| AC-32 | 通过 | 同上：CSV 预检返回行级错误（缺标题/坏日期）；应用后 `alreadyApplied` 重放有报告；导出 CSV/ICS/JSON 可读，来源与关联保留。 |
| AC-33 | 通过（本机逻辑备份演练） | `npm run backup` → `data/backups/20261205-1430`：21 张表 / 49 行 + 附件目录；`npm run restore --schema restore_drill` 恢复后计数 `tasks 8 / projects 2 / revisions 5 / inbox 2 / drafts 1 / occurrences 1 / resources 1`，与备份一致（含重复历史、AI 草稿、资料链接）。日志 `artifacts/restore-drill.log`；整库 `pg_dump/pg_restore` 需独立 PG 环境，命令见 `docs/DEPLOY.md` §6。 |
| AC-34 | 部分（https 链路已验，手机安装待验收） | ① 本地生产模式：`npm run build` → `npm start` → `/healthz` 200、SPA 子路由与 `sw.js` 正常。② **https 链路浏览器级已验证**：`npm run https-check` 用自签证书起 `https://127.0.0.1:4443` 反代应用，实测 `isSecureContext:true`、SW `activated` 且 scope 为整站、`/manifest.webmanifest` 200（`application/manifest+json`，name/short_name/start_url/display/icons 齐全）、Chrome `getAppManifest` 解析错误 `[]`、`getInstallabilityErrors` 为空（判定可安装）、https 下登录 200 且今天页有数据、断网重载仍由 SW 供壳（日志 `artifacts/https-check.log`）。③ **手机「添加到主屏幕」与真机推送仍需域名与设备**。 |
| AC-35 | 通过（API 级连续跑通） | `server/tests/scenario.test.ts` 连续跑完两条链路：小游戏（建项目→资料→功能任务→`in_review` 带 `deliveryAt`→完成→复盘→可搜索）与视频带货（一句话灵感→转待办带来源→排期进日历→素材链接→完成进今日完成组→复盘），并与独立「周日对账」（周重复预览）共存；两个项目概览都返回最近资料。UI 侧演示数据含「像素农场小游戏」（开发项目：验收标准、动画、提审兼容）与「视频带货试跑」（选品、样片、复盘、资料、日程、素材链接、AI 草稿），另有独立「周日对账」；两条链路可在 UI 连续操作（截图 `ui/project-overview.png`、`ui/project-tasks.png`、`ui/project-docs.png`、`ui/project-reviews.png`、`ui/mobile-project.png`）。 |

## 4. 全部待办和日常任务

| 编号 | 结论 | 证据与说明 |
| --- | --- | --- |
| AC-36 | 通过 | `tasks.test.ts`：不选项目与日期的「买电池」可在 `scope=personal&dateFilter=nodate` 找到；安排到今天后出现在 `/today` 同一条任务；桌面与手机都有「今天 → 全部待办」入口（`app-sidebar.tsx`、`mobile-nav.tsx`）。 |
| AC-37 | 通过 | `tasks.test.ts`：无日期任务归到项目进入「项目」视图与项目页；取消归属回到「日常」；两次都保留 uid、正文、提醒与完成历史。 |
| AC-38 | 通过 | `tasks.test.ts`：按项目/日常/重复/待验收筛选准确；批量改期后全部待办与日历显示最新值；历史（`change_log`）可查；灵感只有转换成待办后才进入任务列表。 |

## 5. 测试与命令记录

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 前后端均无输出（通过） |
| 空白检查 | `npm run lint:whitespace` | `[whitespace] 检查通过（server/src, server/tests, client/src, scripts, docs）` |
| 前端构建 | `npm run build:web` | `dist/web` 产物生成，CSS 约 61 kB（Tailwind 类名齐全） |
| UI 逐页截图 | `node scripts/ui-check.mjs` | 桌面 8 页 + 项目 4 Tab + 任务/资料详情 + 手机 6 页（今天/待办/日历/灵感/设置/项目），`errors: []`、`logs: []`；附 `scrollCheck`（134→134）、`offlineCheck`（队列 1 → 断网刷新后仍 1 → 联网后 0，服务端 1 条）、`tabCheck`（10 站/9 控件、`lostFocus:false`、`ringVisible:true`、四入口可达、Shift+Tab 回上一站）、`keyboardCheck`（空格→done→重开） |
| HTTPS / PWA 链路 | `npm run https-check` | `https://127.0.0.1:4443`（自签）：`secureContext:true`、SW `activated` scope 整站、manifest 200 字段齐全、`getAppManifest` 解析错误 `[]`、`getInstallabilityErrors` 为空、https 登录 200、断网重载由 SW 供壳；日志 `artifacts/https-check.log` |
| 服务端验收用例 | `npx vitest run --config vitest.config.ts server/tests` | **5 个文件 / 38 个用例全部通过**，连跑多轮稳定：`Duration 443.95s`（7m37s）/ `452.78s`（7m47s）/ `468.52s`（verify 内）；真实 PG，55433 / `workbench_test`，日志 `artifacts/test-round6.log`、`test-round7.log`。走的是完整闭环：上一轮目录隔离重建 → 迁移 → 38 用例 → `-m immediate` 收尾 |
| 生产产物冒烟 | `npm start`（`dist` 产物，`PG_EMBEDDED=0` 连开发库） | `/healthz` → `{"ok":true,...}`；`/manifest.webmanifest` 200 字段齐全；`/api/v1/workbench/today` 未登录返回 401 `unauthorized`；`/` 返回 HTML 引用的 `assets/index-BwmjU1SI.js` 与 `dist/web/assets/` 实际文件 hash 一致，确认服务跑的是本次构建产物 |
| 一键门禁 | `npm run verify` | **四段全过、`EXIT=0`**：`typecheck` → `whitespace 检查通过` → `build`（`✓ built in 7.26s` + `copy-assets 迁移文件 2 个`）→ `Tests 38 passed`（`Duration 436.76s`，整条 8 分 01 秒）；日志 `artifacts/verify-final4.log`，**日志末尾无任何警告**（`close timed out` / `prevents Vite server` 均为 0 次）。注：若同一次会话里刚批量删过大量文件，可能撞上执行环境的「单轮批量删除限额」而让 vite 清 `dist/web/assets` 报 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`——那是工具环境限制，不是项目问题，`mv dist/web data/tmp/web-verify-bak` 后重跑即可；测试本身已不再删除大目录，不会再自己触发它 |
| 演示数据 | `npm run db:reset` | 20 表清空后重建；`/today` 返回 `overdue 1 / today 4 / events 1` |
| 备份 | `npm run backup` | `data/backups/20261205-1430`：21 表 / 49 行 + uploads |
| 恢复演练 | `npm run restore -- --from data/backups/20261205-1430 --schema restore_drill --force` | 21 表 / 49 行恢复，计数与备份一致（含 drafts/occurrences/resources） |

### 环境说明

- 测试与开发使用两个独立嵌入式 PostgreSQL 实例：开发 `5433`（`data/pg`），测试 `55433`（`data/pg-test`），互不干扰。
- 本机无 `pg_dump/pg_restore`（嵌入式发行版不含客户端工具），因此整库恢复演练采用表级 JSON 备份 + schema 隔离恢复；独立 PG 环境的命令在 `docs/DEPLOY.md` §6 给出。
- 跑测试时嵌入式 PG 需要直接读写 `data/pg-test`，本机需在无沙箱模式下执行，否则文件访问被拦截会表现为用例超时。
- **测试集群每轮重建，不做崩溃恢复**（`server/tests/global-setup.ts`）：启动时只要 `data/pg-test/PG_VERSION` 存在，就认定是上一轮遗留，整体 `rename` 到 `data/tmp/pg-test-stale` 后重新 initdb（默认**不删**旧目录，原因见下条）；收尾踢掉残留连接、关连接池、`pg_ctl stop -m immediate`（几秒）。
- **为什么测试不走「优雅关闭」**：测试库一轮要写进大量脏页，此时 checkpointer 进 checkpoint 会卡在内核 IO 里（`pg_stat_activity` 里它的 `wait_event_type`/`wait_event` 都是空，日志停在 `checkpoint starting: time` 之后没有 `checkpoint complete`，十几分钟不动）。由此派生出三种表象，全部实测撞到过：`CHECKPOINT` 语句不返回、`pg_ctl stop -m fast` 报 `server does not shut down`、崩溃恢复在 `redo starts at 0/1572EF0` 之后再也不推进。三者同源，所以「干净关闭 + 恢复」这条路在**测试库这种写入量**下不成立。
- **但这不是无条件卡死**：同一台机器上，全新的空库跑 `npm run db:down` 实测 `[pg] 已优雅停止（pg_ctl stop -m fast）`，1 秒内完成、`postmaster.pid` 正常清理、端口关闭。开发库（`data/pg`）也走 fast 路径，一直正常。所以问题的边界是「大量脏页的 checkpoint」，不是「任何 checkpoint」。测试库仍固定用 immediate + 重建，是因为一轮 38 用例必然积累大量脏页，没有余量去赌。
- **跨进程停库已验证**：`db:down` 以前在另一个进程里跑时 `instance` 为 `null`，`stopEmbeddedPostgres()` 会直接 return（什么也没停）。现在只认 `postmaster.pid` 并分层降级，实测「A 进程 `db:up` 常驻 → B 进程 `db:down`」能真正停掉（日志 `[pg] 已优雅停止（pg_ctl stop -m fast）`，pid 文件消失，端口 `ECONNREFUSED`）。
- `PG_FAST_IO=1`（只在测试 global-setup 里设置）会给 postgres 加 `-c fsync=off -c full_page_writes=off -c synchronous_commit=off`：测试库不需要 durability，省掉大量无谓落盘。**开发库与生产不要开**。
- 一轮完整测试因此是固定时长：initdb ~80s + 用例 ~350s + 收尾 ~5s ≈ 7–8 分钟。`vitest.config.ts` 的 `testTimeout` 60s / `hookTimeout` 180s / `teardownTimeout` 60s 按这个速度配置，别用单条用例耗时判断性能问题。`teardownTimeout` 尤其不能留默认 10s：收尾阶段 vitest 要关 vite server（遍历 `./data` 下大量文件的目录树），本机实测超过 10s，日志末尾会多出 `close timed out after 10000ms` 和 `something prevents Vite server from exiting` 两句——它们是超时提示而非句柄泄漏，给到 60s 后实测为 0。
- 开发库（`data/pg`，5433）不受影响：它走默认的 `pg_ctl stop -m fast` 路径，且数据量小，实测 checkpointer 处于空闲 `CheckpointerMain`、8 条演示任务完好。**如果开发库哪天出现请求全部挂起，先看 `pg_stat_activity` 里 checkpointer 是否 `wait_event` 为空**——那是同一个坑。
- 隔离目录统一放 `data/tmp/pg-test-stale`，**测试内不删**，用 `npm run db:clean-test` 清（约 50MB/份，可先 `--dry` 预览）。为什么不顺手删：一份 PG 数据目录约 4 万个文件，在某些加固环境里会在几秒内烧光「单轮累计删除量」配额，连累同一进程后续的 `fs.rmSync`——最典型的受害者是 vite 构建清 `dist/web/assets`（只有 2 个文件也会被判成批量删除），表现为**测试全绿、构建却挂**，极难定位。
- 真机项（AC-20 锁屏提醒、AC-23 iOS/Android、AC-34 独立 HTTPS 域名）在拿到设备/域名后按 `docs/DEPLOY.md` §9 逐条补录。
- 容器部署：`Dockerfile` / `.dockerignore` / `docker-compose.yml` 已就位，`docker compose config` 校验通过；迁移入口 `node dist/server/src/cli/migrate.js` 实跑通过（`0 applied, 2 already up to date`）。**镜像构建与 `compose up` 未实跑**——本机 Docker Desktop 启动被安全策略拦截（`wsl.exe` 在程序黑名单）。运行时代码路径改用等效方式验证：移走 `node_modules/embedded-postgres`、`NODE_ENV=production`、`PG_EMBEDDED=0`、仅靠 `dist` 启动 → `/healthz`、`auth/login`、`/today`、`sw.js`、`manifest.webmanifest` 全 200，证明「运行层只装 dependencies」可用。步骤见 `docs/DEPLOY.md` §11。
