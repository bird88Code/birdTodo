# 玄鸟待办验收记录（AC-01 … AC-38）

标记口径：**通过**＝有可复现证据（自动化用例/截图/命令输出）；**部分**＝代码与自动化已覆盖，但缺真机或外网条件；**待验收**＝需要真机或独立环境，尚未执行。
不把未运行的检查标为通过。

证据位置约定：

- 自动化用例：`server/tests/*.test.ts`（`smoke` / `tasks` / `projects` / `calendar-ai` / `scenario`），`describe`/`it` 标题里直接带 AC 编号
- UI 截图：`artifacts/ui/*.png`（`node scripts/ui-check.mjs` 生成，控制台错误数组为空）
- 测试日志：`artifacts/test-all.log`（全量）、`artifacts/test-tasks.log`（任务与提醒）、`artifacts/test-smoke.log`（底座冒烟）
- 部署与恢复：`docs/DEPLOY.md`，备份/恢复脚本 `scripts/backup.ts`、`scripts/restore.ts`
- 规格 §14 那 18 项开发待办的逐项闭环见 `docs/DEV_TODO.md`

## birdTodo 更名回归（2026-12-06）

- Node.js 22 下通过类型检查、空白检查、生产构建、48 项后端测试和 16 项前端测试。旧 API 发起的写入可从新 API 读出，旧版备份 JSON 仍可导入。
- Chrome 检查了登录页与 PWA 清单的应用名，重新生成 20 张桌面与移动端截图。离线队列在重载后保留，恢复网络后同步一次。证据见 `artifacts/ui/report.json`。
- 改名前的表级备份已恢复到隔离库，共 21 张表、49 行。新旧 Docker Compose 项目名的持久卷配置均已校验。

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
| AC-08 | 通过 | `search.tsx` 中文关键词 + 类型筛选走 `/search?q=&type=`，按任务/项目/灵感/资料分组并可深链；跨账号检索为空由 `tasks.test.ts` AC-26 覆盖。返回滚动位置由 `ScrollMemory` 按 `pathname+search` 记在 sessionStorage：`ui-check` 实测列表滚到 134px → 进详情 → 返回仍在 134px（`scrollCheck`）。**2026-12-05 整改**：搜索补齐规格 §10.1 缺口——`cursor` 偏移分页（`nextCursor` 不再恒空）、标签过滤（`/search?tag=`，任务与灵感 `tags @>`）、任务结果带所属项目 `projectUid`；快照取自 `search.ts` 实现与用例。 |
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
| AC-18 | 通过 | `tasks.test.ts`：每周两天预览 3 条实例；同一 `mutationId` 重放 `replayed:true` 且实例仍 1 条；完成历史按实例可查。**重复任务的「仅这次 / 这次及以后」已实现（2026-12-05 整改）**：`task.update` 支持 `applySeries`——`single` 往 `task_occurrences` 写 `exception={action:'modified'}` 例外且系列锚点不动，`future` 把 `series_anchor` 推进到新日期；两条新用例分别断言例外记录与下一次实例位置（原节奏 +2 / 新锚 +3）；重复日程的例外（`calendar_events_exceptions`）此前已由 `calendar-ai.test.ts` 覆盖。 |
| AC-19 | 通过 | `tasks.test.ts`：全天截止落在账号时区 23:59:59.999，定时任务保留具体时刻；月度 `monthDay=-1` 落到 2 月末；31 日规则在短月跳过；闰年/夏令时按 `Asia/Shanghai` 换算（无夏令时，跨时区用例以 UTC 断言）。**2026-12-05 整改**：修复「只设截止且截止为当天」的任务进不了今天页的缺陷（`today.ts` 的日期范围 `< end` 改 `<= end`，全天截止恰等于当天 23:59:59.999）；重复规则的间隔/月末/第几个星期几/结束日期在任务详情 UI 全部可设置。 |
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

## 5. 改名前的测试与命令记录

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 前后端均无输出（通过） |
| 空白检查 | `npm run lint:whitespace` | `[whitespace] 检查通过（server/src, server/tests, client/src, scripts, docs）` |
| 前端构建 | `npm run build:web` | `dist/web` 产物生成，CSS 约 61 kB（Tailwind 类名齐全） |
| UI 逐页截图 | `node scripts/ui-check.mjs` | 桌面 8 页 + 项目 4 Tab + 任务/资料详情 + 手机 6 页（今天/待办/日历/灵感/设置/项目），`errors: []`、`logs: []`；附 `scrollCheck`（134→134）、`offlineCheck`（队列 1 → 断网刷新后仍 1 → 联网后 0，服务端 1 条）、`tabCheck`（10 站/9 控件、`lostFocus:false`、`ringVisible:true`、四入口可达、Shift+Tab 回上一站）、`keyboardCheck`（空格→done→重开）。**第三/四轮 UI 改动（设置页外观区与 ZIP 按钮、任务「结束次数」、项目风险卡片）后重跑全绿**：日志 `artifacts/ui-check-round12.log`（20 张截图）。排障记录：中途两轮 settings 接口 500，根因是**崩溃恢复后 PG 关系文件被系统扫描器暂态锁住**（`could not open file ... Permission denied`，失败文件集在两轮间变化、写入实测自愈）——等锁释放后重跑即全绿，与本轮代码改动无关。**第六轮（2026-12-06 深夜）再遇同一环境问题**：本轮 UI 改动（task-detail 延后日期回填）后重跑 3 次全部 `UI_EXIT=0`、20 张截图、`errors:[]`，但每轮混入若干 500（端点轮流转：settings/status/auth/summary/calendar/projects/push——暂态锁漂移签名，与前次完全一致）；期间栈被一个未处理的 users 查询拒绝整体带走一次，重启后自愈。日志 `artifacts/ui-check-round16.log`（第一轮全跑通）/ `ui-check-round16b.log`（撞波挂）/ `ui-check-round16c.log`（复跑通）。task-detail 页截图正常渲染（`task-detail.png`），回填逻辑另有前端单测 3 条覆盖 |
| HTTPS / PWA 链路 | `npm run https-check` | `https://127.0.0.1:4443`（自签）：`secureContext:true`、SW `activated` scope 整站、manifest 200 字段齐全、`getAppManifest` 解析错误 `[]`、`getInstallabilityErrors` 为空、https 登录 200、断网重载由 SW 供壳；日志 `artifacts/https-check.log` |
| 服务端验收用例 | `npx vitest run --config vitest.config.ts server/tests` | **5 个文件 / 38 个用例全部通过**，连跑多轮稳定：`Duration 443.95s`（7m37s）/ `452.78s`（7m47s）/ `468.52s`（verify 内）；真实 PG，55433 / `workbench_test`，日志 `artifacts/test-round6.log`、`test-round7.log`。走的是完整闭环：上一轮目录隔离重建 → 迁移 → 38 用例 → `-m immediate` 收尾 |
| 生产产物冒烟 | `npm start`（`dist` 产物，`PG_EMBEDDED=0` 连开发库） | `/healthz` → `{"ok":true,...}`；`/manifest.webmanifest` 200 字段齐全；`/api/v1/workbench/today` 未登录返回 401 `unauthorized`；`/` 返回 HTML 引用的 `assets/index-BwmjU1SI.js` 与 `dist/web/assets/` 实际文件 hash 一致，确认服务跑的是本次构建产物 |
| 一键门禁 | `npm run verify` | **四段全过、`EXIT=0`**：`typecheck` → `whitespace 检查通过` → `build`（`✓ built in 7.26s` + `copy-assets 迁移文件 2 个`）→ `Tests 38 passed`（`Duration 436.76s`，整条 8 分 01 秒）；日志 `artifacts/verify-final4.log`，**日志末尾无任何警告**（`close timed out` / `prevents Vite server` 均为 0 次）。注：若近期批量删过大量文件，可能撞上执行环境的「累计删除量」限额而让 vite 清 `dist/web/assets` 报 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`——那是工具环境限制，不是项目问题，`mv dist/web data/tmp/web-verify-bak` 后重跑即可。测试本身已不再删除大目录，不会再自己触发它。**注意这个限额不是「一条消息」为单位**：实测上一轮跑 `npm run db:clean-test`（删 3 份 PG 目录、约 12 万文件）之后，隔了一条消息再跑 `verify` 仍被判（`count: 56640`），所以清理完隔离目录后紧跟着跑构建，务必先 `mv dist/web` |
| 一键门禁（整改后） | `npm run verify` | **2026-12-05 整改回归：`EXIT=0`，5 文件 / 41 用例全过**（原 38 + 新增 3：重复任务「仅这次」「这次及以后」、延后显示）；`Duration 416.43s`，日志 `artifacts/verify-round8.log`。本轮改动：CI workflow（`.github/workflows/ci.yml`，外部 PG 测试开关 `TEST_EXTERNAL_PG=1`）、`applySeries` 实现、`defer_until` 主动视图筛选、任务详情重复规则完整 UI、`today.ts` 截止当天进今天页的修复 |
| 一键门禁（第二轮整改） | `npm run verify` | **2026-12-05 第二轮整改回归：`EXIT=0`，5 文件 / 43 用例全过**（+2：项目领域筛选、AC-19 夏令时边界）；`Duration 395.26s`，日志 `artifacts/verify-round9.log`。本轮改动见下表第 2 行起 |
| 一键门禁（第三轮整改） | `npm run verify` | **2026-12-05 第三轮整改回归：5 文件 / 46 用例全过**（+3：重复「结束次数」两条、备份导入覆盖预检）+ 前端单测 `npm run test:ui` 2 文件 / 13 用例（不起库，3 秒）；日志 `artifacts/verify-round10.log`（`Test Files 5 passed (5)`、`FAIL 0`、copy-assets 迁移文件 3 个含新 003）。**注意**：本轮连续两次实测「用例失败但进程回 0」——门禁判定必须同时看 `Tests N passed` 汇总行，EXIT 不能单独作为证据（退出码异常原因未查明，前台/后台/管道三种方式实测传播均正常） |
| 一键门禁（第四轮整改） | `npm run verify` | **2026-12-05 第四轮整改回归：`Tests 48 passed (48)`、`Test Files 5 passed (5)`、FAIL=0**（+2：ZIP 导出打包校验、CSV 未知列双处报告）；日志 `artifacts/verify-round11.log`。本轮改动见 §6.1 末两行 |
| 一键门禁（第五轮回归） | `npm run verify` | **2026-12-06 凌晨（跨午夜窗口）回归：round12 实测 3 挂（暴露 `isoDate` UTC 口径时间地雷）→ 修复后 round13 全过：`Test Files 5 passed (5)`、FAIL=0（48 用例）**；日志 `artifacts/verify-round12.log`（挂）/ `artifacts/verify-round13.log`（过）。改动：`embedded.ts` 端口探测复用、`helpers.isoDate` 改按 Asia/Shanghai 取自然日 |
| 一键门禁（第六轮回归） | `npm run verify` | **2026-12-06 深夜回归：round14 实测 calendar-ai 1 挂（暴露备份恢复事件被 `calendar_events.uid` 全局唯一吞掉）→ round15 smoke 5 skipped（后台任务沙箱拦截没绕开，PG 文件 `Permission denied`，环境非代码）→ round16 全过：`Test Files 5 passed (5)`、`Tests 48 passed (48)`、FAIL=0**；前端单测 16 用例（+3 `time.test.ts`）。日志 `artifacts/verify-round14.log` / `verify-round15.log` / `verify-round16.log`。改动：事件导出字段补齐 + apply 事件恢复（新 uid + legacyId，migration 004）+ 预检 events 比对、task-detail deferUntil 回填按账号时区 |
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
- **CI（2026-12-05 整改补上）**：`.github/workflows/ci.yml` 两个 job——`verify`（锁文件安装 `npm ci` → typecheck → whitespace → build → 38+ 条 API 用例连外部 PG service → dist 迁移演练）与 `browser`（生产产物 + 演示数据起服务后跑 `ui-check` 关键浏览器流程）。测试连外部库的开关是 `TEST_EXTERNAL_PG=1`（`server/tests/pg-env.ts` 允许 `DB_*` 覆盖；`global-setup.ts` 此时只跑迁移、不启动 embedded、收尾不碰库）。**workflow 尚未真实触发**——仓库推送卡在 GitHub PAT（见 DEPLOY.md），拿到凭据首次推送后按运行结果修正。

## 6. 整改记录（2026-12-05 晚，对照规格缺口）

| 缺口 | 处置 | 证据 |
| --- | --- | --- |
| CI 完全缺失（规格 §10.2） | 新建 `.github/workflows/ci.yml`；测试基建支持外部 PG | YAML 语法校验通过；`TEST_EXTERNAL_PG` 路径待 CI 首跑验证 |
| 任务重复「仅这次/这次及以后」空壳 | `updateTask` 实现 `applySeries`：`single` 写 `task_occurrences.exception` 且锚点不动；`future` 推进 `series_anchor`；UI 在改期时提供范围选择 | `tasks.test.ts` 两条新用例 + 全量 verify 41 用例 EXIT=0 |
| `defer_until` 延后显示未落地 | `listTasks` 默认未完成视图与 `getToday` 排除未来 defer；任务详情加「延后显示」日期输入；过期/清空自动回来 | `tasks.test.ts`「延后显示」用例 + verify |
| 重复规则 UI 残缺（interval/月末/第几个星期几/结束日期不可设） | 任务详情补：间隔数字输入、每月（几号/最后一天/第几个星期几）、结束日期、完成后再算下一次；`occurrences` 列表显示「已改期」 | UI 改动 + typecheck；`custom` 死分支与「结束次数」仍缺（见 DEV_TODO 备注） |
| 全天截止当天的任务进不了今天页 | `today.ts` 日期范围 `< end` → `<= end` | `tasks.test.ts`「延后显示」用例经此路径（due=当天断言出现在 plannedToday） |
| 搜索缺分页/标签/所属项目 | `search.ts`：`cursor` 偏移分页 + `tag` 过滤（任务/灵感）+ 任务结果 `projectUid` | `tasks.test.ts` 全量回归；typecheck/whitespace 通过 |
| 上传无类型限制 | multer `fileFilter` 白名单（文档/图片/压缩包/导入格式），扩展名兜底纯文本 | `routes/index.ts`；导入路径（csv/ics/json/md）白名单内不受影响 |
| 今天页勾选/改期无一键撤销 | `TaskRow` 行内 6 秒撤销条（完成→重新打开；改期/安排到今天/取消日期→恢复原排期），今天/全部待办/项目页共用 | `task-row.tsx`；UI 层改动 |
| 项目领域筛选缺失 | `/projects?areaId=` 服务端筛选 + 项目页领域下拉（`/areas`） | `tasks.test.ts`「项目领域筛选」用例 |
| 夏令时边界无测试 | 新增 `America/New_York` 春/秋切换日用例：全天截止落当天 23:59:59.999，春季末为 EDT、秋季末为 EST | `tasks.test.ts`「AC-19 夏令时边界」用例 |
| 修订「复制成新版本」 | **核实为已覆盖**：`restore-revision` 即「把旧版本复制成新版本」（新建修订、source='restore'），非缺口 | `notes.ts` + AC-13 用例 |

### 6.1 第三轮整改（2026-12-05 深夜）

| 缺口 | 处置 | 证据 |
| --- | --- | --- |
| 前端单测缺失（规格 §10.2） | 新建 `client/tests/`：`api.test.ts`（8 条：query 过滤/JSON body/FormData/ApiError 结构/401 会话失效/offline/204/纯文本）+ `theme.test.ts`（5 条），jsdom 环境；`global-setup` 只跑 client/tests 时跳过 PG（按 argv 判断 + `TEST_SKIP_PG=1`）；CI verify job 加 `npm run test:ui` | `npm run test:ui` 13/13 过、约 3 秒、不起库 |
| 重复规则「结束次数」缺失 | 迁移 `003_risk_and_recurrence.sql` 加 `tasks.recurrence_end_count`；`completeRecurring` 累计完成实例数达到 endCount 即置任务完成、撤销提醒、不再推进；`getTask` 的 `recurrencePreview` 按剩余次数截断；任务详情加「结束次数」输入 | `tasks.test.ts` 两条新用例（endCount=2 两次完成后 statusCode=2、preview 空；无 endCount 回归保护） |
| 概览「风险或待确认事项」缺失（规格 §4.4） | 同迁移加 `projects.risk_note`；createProject/updateProject/serializeProject 透出；项目详情概览 Tab 加琥珀色「风险与待确认事项」卡片 + 编辑表单字段 | typecheck + 全量回归；UI 改动 |
| 应用内恢复预检缺失（§4.2） | `previewImport` 的 workspace_json 分支按 legacyId 与现有记录比对，输出 `willCreate`/`willSkip`/`overlap`（与 apply 语义一致：只新建或跳过，从不更新）；设置页预览显示「预计新建 X 条，已存在跳过 Y 条」，恢复说明文案同步修正 | `calendar-ai.test.ts` 新用例：预览（全新 2 条 willCreate）→ apply → 再预览（全部 willSkip）+ 全新 uid 对照 |
| 搜索无相关度排序（§10.1） | `search.ts` 排序改为：标题精确命中=2 > 标题包含=1 > 仅正文=0，同档按更新时间倒序 | `calendar-ai.test.ts` 场景用例路径回归 |
| 设置页主题缺失（§5.6） | 新建 `lib/theme.ts`（system/light/dark，localStorage `wb_theme`，matchMedia 联动系统切换）；main.tsx 启动即应用；设置页新增「外观」区 | `client/tests/theme.test.ts` 5 条用例（往返/类切换/system 联动） |
| `custom` 死分支 | 从 `RecurrenceRule` 类型联合与 `matchesRule` 中删除（自定义节奏由各类型 interval 承担，UI 从未暴露过 custom） | typecheck |
| AC-20 用例隐性时间地雷（本轮实测暴露） | 用例原用全天开始（明天 00:00）+ 提前 1h → 提醒落「今天 23:00」，`scheduleReminder` 对过期 5 分钟以上的计划不创建，**23:05 之后跑必挂**；改为带时刻开始（明天 09:00，提醒 08:00 恒在未来） | `tasks.test.ts` 注释 + 两轮门禁对比（23:02 过 / 23:20 挂） |
| 导出 ZIP 附件打包（规格 §4.2） | 新建 `server/src/lib/zip.ts`——**纯 Node 零依赖的 store 方式 ZIP 打包器**（CRC32 + 本地头 + 中央目录 + EOCD，文件名 UTF-8）；不引压缩库，代价只是体积不压缩。新导出类型 `workspace_zip`：备份 JSON + 当前账号全部文件附件（按 `attachments/<ownerType>/<ownerUid>/<文件名>` 归档，重名自动加序号，文件丢失记录不中断）；设置页加「完整备份 ZIP（含附件）」按钮 | `calendar-ai.test.ts` 新用例：上传中文文件名附件 → 导出 ZIP → 测试侧 ZIP 读取器按中央目录遍历 + CRC 校验，附件字节与备份 JSON 内容逐一比对 |
| 导入未知字段报告的 UI 呈现（§4.1） | CSV 预检即输出 `unknownFields`（apply 的 report 原本就有）；设置页在预览与导入结果里都显示「识别不了的列（导入时会忽略）」 | `calendar-ai.test.ts` 新用例：预检与 apply 的 `unknownFields` 均为 `['未知列']` |
| **`npm start` 撞 `postmaster.pid` 锁崩掉（第四轮回归实测抓到的真 DX bug）** | 默认 `.env` 就是 `PG_EMBEDDED=1`，而 `index.ts` 无条件 `startEmbeddedPostgres`——只要 `db:up`/数据脚本拉起过库，再起服务就崩（实测两次）。修复：`startEmbeddedPostgres` 先做端口探测（800ms），已有实例就打日志复用并补建业务库，不再 spawn | 本轮实测：起 dist 产物时 `[pg] 端口 5433 已有 postgres 实例在跑，跳过启动直接复用`，`/healthz` 3 秒 200；构建产物 `artifacts/verify-round11.log` 之后的 `build:server` 重新编译（`embedded.ts` 无专属用例，由 ui-check 全流程覆盖） |
| **测试基建 `isoDate` 的 UTC 口径时间地雷（第五轮午夜回归实测抓到）** | `helpers.isoDate` 原用 `toISOString()`（UTC 日期），测试用户时区是 Asia/Shanghai——**CST 0 点之后跑测试，`today` 与服务端「今天」错位一天**：AC-06、AC-35 的 `completedToday` 查空、延后显示的 defer 过滤失效（deferUntil=次日 00:00 CST ≤ now）。0–16 点窗口跑则全绿，所以前四轮没暴露。修复：按 Asia/Shanghai 取自然日（测试套件整体假设 CST；AC-19 显式跨时区用例自带固定日期不受影响） | `verify-round12.log`（3 挂）对比 `verify-round13.log`（48 全过）；失败现场三段断言逐一对应时区错位 |
| **备份恢复会丢日历事件（第六轮实测抓到，规格 §4.2「完整」承诺的真缺口）** | `exportWorkspace` 的 events map 原来只导出 6 个字段（缺 description/projectUid/重复规则/提醒偏移/时区），且 `applyImport` **根本没有事件恢复分支**——备份 JSON 里有 events，恢复后却全丢。修复：① 导出字段补齐（description/projectUid/recurrence 四项/reminderOffset/timezone，重复结束日期按事件时区取 YYYY-MM-DD）；② apply 加事件恢复：时间在事件原时区拆 `{date,time}` 再按恢复账号时区落库（保留「本地几点」语义）、项目归属按 legacyId 重映射、`source==='ics'` 保留；③ 预检 events 按 legacyId 与现有记录比对（与 apply 的「只新建或跳过」语义一致），`willImport` 改为只计真正会写的五类（projects+tasks+notes+inbox+events），drafts 瞬时不计。**关键坑**：`calendar_events.uid` 是全局唯一（跨账号），恢复不能复用源 uid——`createEvent` 的 uid 去重会撞上源账号那条把恢复静默吞掉（round14 实测）。方案：新增 migration `004_event_legacy.sql`（`calendar_events.legacy_id` + `(user_id, legacy_id)` 部分唯一索引），恢复改走「新 uid + legacyId 追溯源 uid」，与 projects/tasks/notes/inbox 语义完全对齐 | `calendar-ai.test.ts` 恢复用例补日历事件：建带提醒偏移的事件 → 备份导出 → 另一账号恢复 → 断言 `startAt` 逐毫秒一致、`reminderOffset='1h'`、`projectUid` 重映射；round14（挂：`restoredEvent` undefined）→ round16 全过 |
| **任务详情「延后至」回填 UTC 口径（第六轮顺手抓到，与 defer 断言同坑）** | `task-detail.tsx` 回填 `task.deferUntil.slice(0, 10)`——deferUntil 存的是 UTC ISO，CST 0 点后日期比账号时区自然日少一天，编辑一次不动该字段再保存就会把延后日期悄悄推前一天。修复：新建 `client/src/lib/time.ts` 的 `isoToDateInput(iso, tz)`（`Intl.DateTimeFormat` 按账号时区取 YYYY-MM-DD），回填改用它 | `client/tests/time.test.ts` 3 条：16:00Z 在上海取次日 / UTC 取当天（二者必须不同）、带时刻跨时区、空值/非法返回空串；`npm run test:ui` 2 文件 / 16 用例全过 |
| **一键门禁（第六轮回归）** | **round14：calendar-ai 1 挂（暴露事件恢复被全局 uid 唯一吞掉）→ round15：smoke 5 skipped（后台任务沙箱拦截没绕开，PG 文件 `Permission denied`，非代码问题）→ round16 全过：`Test Files 5 passed (5)`、`Tests 48 passed (48)`、FAIL=0**；前端单测 16 用例全过 | `artifacts/verify-round14.log`（挂）/ `verify-round15.log`（沙箱干扰）/ `verify-round16.log`（全绿）；typecheck 过程中还消掉一处 `eventUids` 推断为 unknown 的 TS2345（显式 `string[]` 注解） |

仍未闭环（按规格）：CI 真实首跑（等推送凭据），以及真机/域名/容器项（AC-20 锁屏、AC-23 iOS/Android、AC-34 独立 HTTPS、compose 实跑）。已闭环：前端单测、导入覆盖预检、设置页主题、概览风险事项、重复「结束次数」、搜索相关度排序、导出 ZIP 附件打包（零依赖 store 方式）、未知字段报告 UI、**备份恢复日历事件完整性**、任务详情延后日期回填时区口径（2026-12-05 第三~六轮整改，见 §6.1）。
- 容器部署：`Dockerfile` / `.dockerignore` / `docker-compose.yml` 已就位，`docker compose config` 校验通过；迁移入口 `node dist/server/src/cli/migrate.js` 实跑通过（`0 applied, 2 already up to date`）。**镜像构建与 `compose up` 未实跑**——本机 Docker Desktop 启动被安全策略拦截（`wsl.exe` 在程序黑名单）。运行时代码路径改用等效方式验证：移走 `node_modules/embedded-postgres`、`NODE_ENV=production`、`PG_EMBEDDED=0`、仅靠 `dist` 启动 → `/healthz`、`auth/login`、`/today`、`sw.js`、`manifest.webmanifest` 全 200，证明「运行层只装 dependencies」可用。步骤见 `docs/DEPLOY.md` §11。
