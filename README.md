# 玄鸟待办 · birdTodo

支持电脑和手机同步的个人待办应用：**今天 / 全部待办 / 日历 / 灵感 / 项目**。同一个自建服务供电脑和手机使用，手机按可安装 PWA 运行；所有功能只用一套业务数据，任务在「今天、项目、全部待办、日历」四处引用的是同一条记录。

- 桌面外框：shadcn/ui `sidebar-07`（MIT，固定提交 `f171c8f`），可折叠侧栏，四个主入口 + 「全部待办」子入口 + 固定项目。
- 手机：四项底栏 + 「今天｜全部待办」常驻切换 + 全局新增（可安装 PWA）。
- 业务：任务状态含 `in_review（待验收）`，支持排期/截止/提醒/重复/子任务/检查项；项目含概览、列表、看板、资料、复盘。
- 灵感：一句话即可记录，再转项目 / 转待办 / 归入已有项目，原文与附件保留，重复转换幂等。
- 同步：变更日志 + 变更回执（幂等）+ 版本冲突 + IndexedDB 离线队列 + 冲突面板。
- AI：现有 AI 通过 MCP（或粘贴 JSON）提交整理草稿；应用只显示来源、预览差异，人工勾选后写回。
- 交付：导入导出（CSV / Markdown / 玄鸟待办备份 JSON / ICS）、备份状态、部署与恢复说明、逐条验收记录。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 18 + TypeScript + Vite 5 + Tailwind 3 + React Router 6 + shadcn/ui |
| 后端 | Node 22 + Express 4 + Sequelize 6 + PostgreSQL 17 |
| 本地数据库 | `embedded-postgres`（无需 Docker，自动启停） |
| 测试 | Vitest + Supertest（真实 PostgreSQL，独立测试库与数据目录） |
| 推送 | Web Push（VAPID，可缺省）+ Service Worker |

## 快速开始

```bash
# 1. 安装依赖（Node 22）
npm install

# 2. 复制环境变量
cp .env.example .env

# 3. 初始化数据库（.env 里 PG_EMBEDDED=1 时，首次会自动初始化并拉起嵌入式 PostgreSQL 集群）
npm run db:migrate

# 4. 演示数据（一个开发项目 + 一个长期业务 + 日常待办 + 灵感 + 日程）
npm run db:seed
#   账号：demo@example.com / birdtodo123

# 5. 开发模式：API(4000) + Vite(5173)
npm run dev
#   打开 http://localhost:5173
```

生产构建与启动：

```bash
npm run build      # 前端到 dist/web，服务端到 dist/server
npm start          # 默认 4000，同时托管 dist/web（SPA 回退 + PWA 壳）
```

`.env` 关键项（完整见 `.env.example`）：

```ini
PORT=4000
DB_HOST=127.0.0.1
DB_PORT=5433
DB_NAME=birdtodo
DB_USER=birdtodo
DB_PASSWORD=birdtodo
PG_EMBEDDED=1          # 本地/单机：由应用拉起嵌入式 PostgreSQL
SESSION_SECRET=        # 留空会生成并写入 data/.session-secret
VAPID_PUBLIC_KEY=      # 真机推送需要；不配也可用站内提醒
VAPID_PRIVATE_KEY=
```

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | API + 前端热更新 |
| `npm run build` / `npm start` | 生产构建 / 启动（`build:server` 会把 `.sql` 迁移一并复制进 `dist`） |
| `npm run db:migrate:dist` | 用编译产物跑迁移（运行时镜像没有 tsx，容器与精简部署用这个） |
| `npm run typecheck` | 前后端 TypeScript 检查 |
| `npm test` | 全部服务端与服务端集成测试（真实 PG） |
| `npm run db:migrate` | 执行迁移（事务内按文件名顺序） |
| `npm run db:seed` | 演示数据（已存在账号时跳过） |
| `npm run db:reset` | 清空并重建演示数据（仅开发） |
| `npm run db:clean-test` | 清掉测试遗留的 `data/tmp/pg-test-stale*`（每份约 50MB）；测试内不做删除，所以要手动清 |
| `npm run db:up` / `db:down` | 单独启动/停止嵌入式 PostgreSQL；`db:down` 按 `postmaster.pid` 走 `pg_ctl stop -m fast`，可以在另一个终端里停 `db:up` 起的库 |
| `npm run backup` | 整库逻辑备份到 `data/backups/<时间>`（表 JSON + 附件），见 `docs/DEPLOY.md` |
| `npm run restore -- --from <目录> (--db <库> \| --schema <模式>)` | 恢复到隔离环境，用于 AC-33 演练 |
| `node scripts/ui-check.mjs` | 无头 Chrome 逐页截图、控制台错误、返回滚动位置、Tab 遍历、断网补传（含刷新后补传），产物 `artifacts/ui`；它造的检查数据会软删进回收站，介意就跑 `npm run db:reset` |
| `npm run https-check` | 自签 HTTPS 反代（4443→4000）+ 无头 Chrome，核对安全上下文、manifest 解析、安装性、SW scope、https 下登录与离线壳；需先生成证书，见脚本头注释 |
| `npm run verify` | 一条命令跑门禁：`typecheck` → `lint:whitespace` → `build` → `test:api` |
| `npm run package:all -- --version 1.0.0 --channel prod` | 一次前端构建出三份产物：Windows NSIS 安装包、Android arm64 APK、网页归档，见 `docs/PACKAGING.md` |
| `npm run package:windows` / `package:android` / `package:web` | 复用已准备的 `dist/web` 单独出某一端 |
| `npm run tauri -- dev` | Tauri 桌面壳的开发模式（连本机 4000 的 API） |
| `docker compose up -d --build` | 容器部署：PostgreSQL + 一次性迁移 + 应用，见 `docs/DEPLOY.md` §11 |

## 桌面版与手机安装包

安装版（Tauri 2）和网页共用同一套前端与同步接口，区别只在会话存储、文件保存和提醒投递：

- Windows：NSIS 按当前用户安装，设置页「版本与构建」能看到版本、构建标识、渠道和接口地址；会话令牌用当前用户 DPAPI 加密存放。
- Android：arm64 APK，`minSdk 24`，状态栏走边到边安全区，提醒用 AlarmManager + 通知渠道，点通知回到对应任务或日期。
- 网页：继续用 Cookie 会话与 Service Worker，安装版不注册 SW、改用 HashRouter。

打包命令、渠道配置、签名与 CI 见 `docs/PACKAGING.md`；发布计划与逐条验收矩阵见 `docs/TAURI_RELEASE_PLAN.md`，本轮验收结果见 `docs/ACCEPTANCE_TAURI_1.0.0.md`。


## 目录

```
server/src
  app.ts              安全头、CORS、会话、REST、MCP、静态资源与 SPA 回退
  config.ts           环境变量与目录（data/uploads/exports/backups）
  routes/index.ts     /api/v1/birdtodo 全部端点
  mcp.ts              JSON-RPC over HTTP（Bearer wb_ai_ 令牌）
  db/                 迁移、模型、嵌入式数据库
  lib/                时区与日期、重复规则、鉴权、错误、HTTP
  services/           今天、任务、项目、资料、灵感、日历、ICS、提醒、AI、同步、导入导出、搜索
client/src
  components/ui       shadcn/ui 基础组件（sidebar-07 同源）
  components/Shell    外框、导航、全局新增、同步面板、底栏
  components/Task     任务行
  components/Project  项目任务视图、看板、AI 草稿审阅
  pages               今天、全部待办、日历、灵感、项目、项目工作区、任务、资料、搜索、设置、回收站
  lib                 API、离线队列、应用上下文、useApi
server/tests          冒烟 + 验收测试（AC 编号见 describe）
scripts               迁移、播种、重置、UI 检查、备份
docs                  部署与备份、上游数据迁移映射、验收记录
```

## 路由

| 路由 | 说明 |
| --- | --- |
| `/today` | 今天：逾期 / 今天要做 / 今天完成 / 今日日程，按全部·日常·项目筛选 |
| `/tasks?scope=all\|personal\|project&status=&dateFilter=` | 全部待办：三视图 + 无日期/重复/待验收/历史 + 批量操作 + 撤销 |
| `/calendar?view=month\|week\|day&date=YYYY-MM-DD&projectUid=` | 日历：排期、截止标记、独立日程、重复投影、外部订阅、拖拽改期 |
| `/inbox` | 灵感：速记、未整理/已转化/已归档、三种转换 |
| `/projects` | 项目总览：卡片/列表、状态/类型/排序、归档筛选、固定 |
| `/project/:uid?tab=overview\|tasks\|docs\|reviews` | 项目工作区：概览、待办（列表/看板/日历）、资料、复盘与 AI 草稿 |
| `/task/:uid` | 任务详情：正文、状态、排期/截止/提醒/重复、子任务、检查项、实例 |
| `/note/:uid` | 资料：Markdown 编辑/预览、分组、修订历史与恢复 |
| `/search?q=` | 跨页面搜索（任务/项目/灵感/资料/附件名称） |
| `/settings` | 账号、时区、密码、AI 令牌、推送订阅、日历订阅、导入导出、备份状态 |
| `/trash` | 回收站（恢复删除的待办） |

## 数据与一致性

- **唯一任务表**：`tasks.project_id` 可空。今天页、全部待办、项目页、日历都是同一张表的查询投影，不存在把笔记正文或看板列反推成任务状态的逻辑。
- **状态编码**沿用上游整数：`0` 待做、`1` 进行中、`2` 完成、`3` 归档、`4` 等待、`5` 取消、`6` 已排期、`7` 待验收（本项目新增）。
- **日期语义**：全天 `start` 存当日 00:00，全天 `due` 存当日 23:59:59.999（按账号时区）；带时间按账号时区解析，带 `Z` 按绝对时刻。
- **重复**：`recurrence_type` + 规则列 + `series_anchor` + `task_occurrences`（`occurrence_key` 幂等）。月末规则在短月跳过；每周可多天。
- **同步**：所有写入口（REST、MCP、离线回放）经同一服务层。客户端每次写入带 `mutationId`；服务端 `mutation_receipts` 以 `(user, mutationId)` 去重，同编号不同内容返回 `idempotency_conflict`；`baseRevision` 不匹配返回 `409 version_conflict` 并带 `details.current`。

## AI 接入

1. 设置页生成 AI 令牌（只显示一次，形如 `wb_ai_…`）。
2. MCP 地址：`https://<你的域名>/mcp`，请求头 `Authorization: Bearer <令牌>`。
3. 工具：`list_projects`、`get_project_context`、`submit_project_draft`、`create_task`、`search`。
4. 草稿合同：`schemaVersion=1`，`kind=project_import|project_update|review`，`sourceRefs[]` + `proposals[]`（`key`、`action`、`title`、`sourceKeys`、`evidenceStatus`）。同一份草稿按内容哈希去重。
5. 草稿只进「待审阅」。项目页「复盘」标签里预览差异、勾选建议、写回项目；期间项目被改动会返回 409，草稿与项目内容都保留。

## 文档

- [部署、备份与恢复](docs/DEPLOY.md)
- [开发待办 18 项闭环](docs/DEV_TODO.md)
- [上游数据迁移映射](docs/UPSTREAM_MAPPING.md)
- [逐条验收记录](ACCEPTANCE.md)
- [第三方来源与许可](THIRD_PARTY_NOTICES.md)
