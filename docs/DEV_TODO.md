# 开发待办闭环（规格第 14 节 18 项）

对应《副业工作台-完整版产品技术规格》§14。逐项给出：实现位置、验收编号、可复现证据、剩余项。
验收细节与逐条结论见 [`../ACCEPTANCE.md`](../ACCEPTANCE.md)，本文件只做「待办 → 落地」的索引。

状态口径：**完成**＝有自动化或可复现证据；**部分**＝核心已验，仍缺真机/外网条件；**待验收**＝依赖设备或独立环境。

## A. 底座与开发环境

| # | 待办 | 状态 | 实现位置 | 验收 | 证据 |
| --- | --- | --- | --- | --- | --- |
| A1 | 核对上游许可证与包声明，冻结底座版本，记录复用文件与参考映射 | 完成 | `THIRD_PARTY_NOTICES.md`、`docs/UPSTREAM_MAPPING.md` | AC-01 | Tududi v2.1.6 根 `LICENSE`=MIT / `package.json:65`=ISC 的差异与处置（不复制源码，仅沿用字段与状态语义）；`sidebar-07` 固定提交 `f171c8f` 的逐文件改动表；备选 Super Productivity v20.2.0（MIT）存证 |
| A2 | 跑通安装、构建、登录、数据库备份及旧数据迁移，保存基线回归 | 完成 | `scripts/migrate.ts`、`scripts/seed.ts`、`scripts/backup.ts`、`scripts/restore.ts` | AC-02、AC-33 | `smoke.test.ts` 注册/登录；备份 21 表 / 49 行 → `--schema` 隔离恢复计数一致（`artifacts/restore-drill.log`）；旧数据 `workspace_json` 按 `legacy_id` 保留 uid 与关系（AC-32 用例） |
| A3 | 确认任务状态、项目归属、计划/截止字段、重复标识及兼容路由的映射 | 完成 | `docs/UPSTREAM_MAPPING.md`、`server/src/lib/`、`server/src/services/tasks.ts` | AC-05、AC-18 | 状态整数表（含本项目新增 `7 待验收`）、字段映射表、路由映射表；`start_has_time`/`due_has_time`、`series_anchor`、`task_occurrences` 的延伸说明 |

## B. 外框、今天和全部待办

| # | 待办 | 状态 | 实现位置 | 验收 | 证据 |
| --- | --- | --- | --- | --- | --- |
| B1 | 接入桌面 `sidebar-07`，实现折叠、四主入口、「全部待办」子入口及常用项目固定 | 完成 | `client/src/components/ui/sidebar.tsx`、`components/Shell/app-sidebar.tsx` | AC-03 | 保留 `SidebarProvider`/`SidebarInset`/`collapsible="icon"`/`SidebarRail`；折叠状态写 `sidebar_state` Cookie；固定项目走 `/projects/:uid/pin`；截图 `artifacts/ui/today.png` |
| B2 | 手机四项底栏、全局新增和「今天｜全部待办」常驻切换 | 完成（键盘弹起属真机项） | `components/Shell/mobile-nav.tsx`、`global-add.tsx` | AC-04、AC-36 | 截图 `artifacts/ui/mobile-*.png`（6 页）；`mobile-nav.tsx` 的「今天｜全部待办」切换 + safe-area 内边距 |
| B3 | 复用 `/tasks` 做全部、日常、项目三视图，补齐无日期、重复、状态与历史筛选 | 完成 | `client/src/pages/tasks.tsx`、`server/src/services/tasks.ts` | AC-36…AC-38 | `tasks.test.ts`：`scope=personal&dateFilter=nodate` 找回无日期任务；按项目/日常/重复/待验收筛选；`status=all` 才含已完成 |
| B4 | 快速新增、编辑、完成、批量改期、归入项目/取消归属、撤销，跨视图同一任务 | 完成 | `routes/index.ts` 的 `task.transition`/`task.update`/`batch`、`components/Task/*` | AC-05…AC-08、AC-37、AC-38 | `tasks.test.ts`（11 条，含跨视图同 uid、批量改期）；`ui-check` 的 `keyboardCheck`（空格完成→重开）、`tabCheck`（10 站键盘可达）、`scrollCheck`（134→134） |

## C. 灵感、项目和资料

| # | 待办 | 状态 | 实现位置 | 验收 | 证据 |
| --- | --- | --- | --- | --- | --- |
| C1 | 无标题速记、附件和来源；转项目/转待办/归入已有项目，保留来源与重试幂等 | 完成 | `server/src/services/inbox.ts`、`pages/inbox.tsx` | AC-09 | `projects.test.ts`：三种转换各自可打开，重试 `converted:false` 不重复创建；`origin_links` 保留原文 |
| C2 | 项目概览、任务列表/看板、待验收、子任务与检查项 | 完成 | `pages/project.tsx`、`services/projects.ts`、`services/tasks.ts` | AC-10…AC-12 | `projects.test.ts`：只填名称即可建项目；`columns[].items` 五列一致 + `overLimit`；父任务未完成子任务时 409 `subtasks_pending`、`cascadeSubtasks` 级联 |
| C3 | 资料分组、笔记模板、修订历史、复盘与归档恢复 | 完成 | `services/notes.ts`、`services/templates.ts`、`pages/note.tsx` | AC-13…AC-15 | `projects.test.ts`：模板 `ops_playbook` 建资料；改正文产生 2 条修订；恢复旧版新增 `source='restore'`；复盘按 `noteType=review` 可搜可筛 |

## D. 日历和提醒

| # | 待办 | 状态 | 实现位置 | 验收 | 证据 |
| --- | --- | --- | --- | --- | --- |
| D1 | 日/周/月视图与项目筛选，计划、截止、独立日程的创建与改期 | 完成 | `pages/calendar.tsx`、`services/calendar.ts` | AC-16、AC-17、AC-22 | `calendar-ai.test.ts`：范围查询覆盖计划/截止/独立日程；拖拽改期走同一 `task.update`；手机月视图有「所选日期当天」清单（`mobile-calendar.png`） |
| D2 | 重复实例、单次例外、时区边界与重复完成幂等 | 完成 | `server/src/lib/recurrence.ts`、`task_occurrences` | AC-18、AC-19 | `tasks.test.ts`：每周两天预览 + 完成后只记一次实例、重试不重复；月末规则 2 月落 28 日、31 日规则短月跳过；全天截止按账号时区落 23:59:59.999 |
| D3 | 预约提醒、锁屏推送、ICS 导入导出与外部订阅故障处理 | 部分（改期撤销已验，锁屏待真机） | `services/reminders.ts`、`services/ics.ts`、`client/public/sw.js` | AC-20（部分）、AC-21（完成） | `tasks.test.ts`「AC-20 提醒排期与改期撤销」：旧时刻 `cancelled`、新时刻一条 `pending`、`upcoming` 只剩新时刻。ICS 导出 `BEGIN:VCALENDAR`、二次导入 `skipped`、订阅失败保留 `lastStatus:'error'` + `lastFetchedAt`。**锁屏收通知并点开目标需真机**（`docs/DEPLOY.md` §9） |

## E. 手机电脑同步

| # | 待办 | 状态 | 实现位置 | 验收 | 证据 |
| --- | --- | --- | --- | --- | --- |
| E1 | 统一变更日志、前台刷新、离线队列、稳定 UID 与服务端写入幂等 | 完成 | `server/src/services/sync.ts`、`client/src/lib/offline.ts`、`OfflineQueue` | AC-24、AC-27 | `ui-check` 的 `offlineCheck`：断网建任务入队 1 → **断网刷新后仍为 1**（`shellOffline:true`）→ 联网重载后 0、服务端恰好 1 条；`mutation_receipts` 重放返回 `replayed:true`，同号异内容 `idempotency_conflict` |
| E2 | 两端版本冲突、重试与账号隔离，留存 Windows/iOS/Android 结果 | 部分（iOS/Android 待真机） | `sync.ts` 的 `baseRevision` 校验、`SyncPanel` 冲突面板 | AC-23（部分）、AC-25（完成）、AC-26（完成） | `tasks.test.ts`：第二次写入带旧版本 → 409 `version_conflict` + `details.current`；跨账号读/搜/改均 404。Windows 桌面已验（`ui-check` 全绿），iOS/Android 待验收 |

## F. AI 整理与交付

| # | 待办 | 状态 | 实现位置 | 验收 | 证据 |
| --- | --- | --- | --- | --- | --- |
| F1 | 现有 AI 的项目读取与整理草稿、差异预览、选中应用、版本冲突与授权撤回 | 完成 | `server/src/mcp.ts`、`services/ai.ts`、`components/Project/draft-review.tsx` | AC-28…AC-31 | `calendar-ai.test.ts`：MCP 工具链提交草稿 → 状态 `pending`；按 `payload_hash` 去重；应用草稿建资料首版修订记 `source='ai_draft'`；项目被改动返回 409 且草稿与项目都保留；令牌可撤销 |
| F2 | 批量导入、导出、隔离环境备份恢复、真实环境部署演练 | 部分（手机安装与容器未实跑） | `services/io.ts`、`scripts/backup.ts`、`scripts/restore.ts`、`scripts/https-check.mjs`、`Dockerfile`、`docker-compose.yml` | AC-32、AC-33（完成）、AC-34（部分） | 导入导出 CSV/Markdown/工作台 JSON/ICS 已验；备份恢复演练计数一致；本地生产模式 `npm run build && npm start` → `/healthz` 200。**https 链路已浏览器级验证**（`npm run https-check`：安全上下文、SW scope、manifest 解析、安装性检查、https 登录、断网供壳，日志 `artifacts/https-check.log`）。**手机「添加到主屏幕」需真机与域名**；容器 `compose up` 未实跑（本机 Docker 被安全策略拦截，见 `docs/DEPLOY.md` §11） |
| F3 | 用「小游戏」「视频带货」「独立日常待办」跑完整链路，核对验收编号与设备证据 | 完成（API 级；真机证据见 D3/E2/F2） | `server/tests/scenario.test.ts` | AC-35…AC-38 | 场景 A：小游戏建项目→资料→功能任务→`in_review`→完成→复盘→搜索命中；场景 B：一句话灵感→转待办→排期→日历命中→资料→完成→今日完成→复盘；独立「周日对账」周重复共存 |

## 汇总

- 18 项中 **14 项完成**、**4 项部分**（D3、E2、F2，以及 B2 的键盘弹起细节）。
- 阻塞项全部是「设备或域名」：锁屏推送（AC-20）、iOS/Android（AC-23）、独立 HTTPS 域名（AC-34）、容器实跑（本机 Docker 启动被安全策略拦截）。
- 自动化基线：`npx vitest run --config vitest.config.ts server/tests` → 5 文件 / 38 用例，约 7–8 分钟（`test-round6.log`）；`node scripts/ui-check.mjs` → 截图 + 控制台错误 + 滚动恢复 + Tab 遍历 + 断网补传；`node scripts/https-check.mjs` → HTTPS 安全上下文、SW、manifest 可安装性、离线壳。
- 测试集群每轮隔离重建（`data/tmp/pg-test-stale`），不走崩溃恢复——本机 checkpoint 会卡在内核 IO，详见 `ACCEPTANCE.md` 的环境说明。
