# 上游映射与复用说明

本文件记录：规格 §2 指定的上游工程，各自在本项目落到了哪个文件、沿用哪些数据语义、做了哪些改动、许可如何处置。
许可细节与逐文件清单见根目录 `THIRD_PARTY_NOTICES.md`。

## 1. 总原则

- **直接复用源码的只有 shadcn/ui `sidebar-07`**（MIT，固定提交 `f171c8ffcd10316e1133fc176d5c67cbe862c03c`）。复用文件、改动逐条可查。
- **Tududi v2.1.6 不复制源码**。只沿用其数据语义（字段命名、整数状态编码、重复规则形态、路由命名习惯），业务代码按本项目独立实现。原因：根 `LICENSE` 写 MIT，而 `package.json:65` 写 `"license": "ISC"`，声明不一致；处置记录见 `THIRD_PARTY_NOTICES.md`。备选 Super Productivity v20.2.0（MIT）已存证，未启用。
- 其余工程（Kaneo / Memos / Life OS / BookStack / Kanboard）**只参考交互与信息架构**，不引入代码、不引入依赖。
- 所有功能共用一套业务数据：任务只在 `tasks` 表，`project_id` 可空；今天/全部待办/项目页/日历都是同一批记录的查询投影；REST、MCP、离线回放都走同一服务层。

## 2. Tududi v2.1.6（业务底座语义）

### 2.1 任务状态编码

| 上游值 | 含义 | 本项目 | 落点 |
| --- | --- | --- | --- |
| 0 | not_started | 待做 | `server/src/services/tasks.ts` `OPEN_STATUSES` |
| 1 | in_progress | 进行中 | 同上；看板「进行中」列 |
| 2 | done | 完成 | 完成时间写 `completed_at` |
| 3 | archived | 归档 | 不出现在默认列表 |
| 4 | waiting | 等待 | 计入开放集 |
| 5 | cancelled | 取消 | 不计入统计完成率 |
| 6 | planned / scheduled | 已排期 | 有 `start_date` 但未开始 |
| **7** | —（本项目新增） | **待验收 in_review** | 进入时写 `delivery_at`；重开清空；`OPEN_STATUSES = [0,1,4,6,7]` |

### 2.2 字段映射

| 上游字段 | 本项目字段 | 说明 |
| --- | --- | --- |
| `uid` | `tasks.uid` / `projects.uid` / `notes.uid` | 业务主键，跨端稳定，前端路由用它 |
| `name` | `tasks.name`、`projects.name` | 任务/项目标题 |
| `note` | `tasks.note`、`notes.content` | 任务正文 / 资料正文（Markdown） |
| `status` | `status`（smallint） | 见 2.1 |
| `project_id` | `project_id`（可空） | 空 = 日常待办；有值 = 项目待办 |
| `parent_task_id` | `parent_uid` | 子任务；同表自关联 |
| `is_checklist_item` | `is_checklist_item` | 检查项与子任务区分；级联完成包含检查项 |
| `priority` | `priority` | 0–3 |
| `start_date` | `start_date` + `start_has_time` | 全天存当日 00:00；有时刻按账号时区 |
| `due_date` | `due_date` + `due_has_time` | 全天存当日 23:59:59.999 |
| `defer_until` | `defer_until` | 等待/延后可见时间 |
| `completed_at` | `completed_at` | 完成/待验收重开时清理 |
| `recurrence_type` | `recurrence_type` | `none/daily/weekly/monthly/yearly` |
| `recurrence_interval` | `recurrence_interval` | 每 N 天/周/月 |
| `recurrence_weekdays` | `recurrence_weekdays` | 每周多选，1=周一…7=周日 |
| `recurrence_month_day` | `recurrence_month_day` | `-1` 表示月末 |
| `recurrence_end_date` | `recurrence_end_date` | 系列截止 |
| （无） | `series_anchor` | 本项目新增：系列锚点日期，保证间隔对齐 |
| （无） | `task_occurrences` 表 | 本项目新增：`occurrence_key` 幂等，单次例外与实例历史 |
| `tags` | `tags`（text[]） | 沿用 |
| `area_id` | `areas` 表 | 领域分类 |

### 2.3 路由映射

| 上游路由 | 本项目路由 | 差异 |
| --- | --- | --- |
| `/today` | `/today` | 保留；增加「逾期 / 今天要做 / 今日完成 / 今日日程」四组与「全部待办」入口 |
| `/tasks` | `/tasks?scope=all\|personal\|project` | 保留并扩展三视图与筛选（无日期/过期/重复/待验收/已完成） |
| `/projects` | `/projects` | 保留；增加归档筛选 |
| `/project/:uid` | `/project/:uid?tab=overview\|tasks\|docs\|reviews` | 保留主路由，增加四 Tab |
| `/notes/:uid` | `/note/:uid` | 保留直达；改为 Markdown 编辑 + 修订历史 |
| `/inbox` | `/inbox`，另保留 `/ideas` 重定向 | 保留；转换动作（项目/待办/归入已有项目）与来源链接 |
| `/calendar` | `/calendar?view=day\|week\|month&date=YYYY-MM-DD&project=` | 保留；统一任务排期/截止/独立日程/重复投影 |
| — | `/task/:uid` | 新增：任务详情面板的可拷贝地址 |
| — | `/search?q=&type=` | 新增：跨任务/项目/灵感/资料搜索 |
| — | `/settings`、`/trash` | 扩展：通知、AI 令牌、日历订阅、导入导出、备份、回收站 |

数据库结构：`server/src/db/migrations/001_init.sql`（20 张表）、`002_sync_and_import.sql`（追加列与索引）。
上游旧数据迁移：`import_jobs` + `legacy_id` 唯一索引，重复导入按 `legacy_id` 与内容哈希去重。

## 3. shadcn/ui `sidebar-07`（直接复用）

| 上游文件（固定提交） | 本项目文件 | 改动 |
| --- | --- | --- |
| `blocks/sidebar-07/page.tsx` | `client/src/components/Shell/app-sidebar.tsx`（`AppShell`） | 演示内容换成 `<Outlet/>`；`SidebarInset` 承载内容区；`AppHeader` 放 `SidebarTrigger` |
| `components/app-sidebar.tsx` | `client/src/components/Shell/app-sidebar.tsx` | 演示数据换四个真实入口 + 「全部待办」子项 + 固定项目；品牌区换本项目名称/图标 |
| `components/nav-main.tsx` | `client/src/components/Shell/nav-main.tsx` | `href` → React Router `NavLink`；「今天」下加「全部待办」子项 |
| `components/nav-projects.tsx` | `client/src/components/Shell/nav-projects.tsx` | 接入账号固定项目；折叠态保留下拉 |
| `components/nav-user.tsx` | `client/src/components/Shell/nav-user.tsx` | 接入当前用户与登出 |
| `components/team-switcher.tsx` | 未使用（单人产品） | — |
| `ui/*.tsx`（21 个） | `client/src/components/ui/*.tsx` | 导入路径改本地 `radix-ui.ts`；`Slot.Root` 适配；Tailwind v4 语法降级为 v3 |

Tailwind v4 → v3 的具体降级（上游模板是 v4 类名）：

| 上游写法 | 本项目写法 |
| --- | --- |
| `w-(--sidebar-width)` | `w-[var(--sidebar-width)]` |
| `calc(var(--sidebar-width-icon)+(--spacing(4)))` | `calc(var(--sidebar-width-icon)+1rem)` |
| `outline-hidden` | `outline-none` |
| `shadow-xs` | `shadow-sm` |
| `field-sizing-content` | 移除 |
| `in-data-[side=…]:*` | 移除 |
| `data-[state=open]:animate-in` | 保留，补 `tailwindcss-animate` 插件 |

保留未动：`SidebarProvider`、`collapsible="icon"`、`SidebarRail`、`SidebarInset`、`SidebarTrigger` 的折叠结构与尺寸变量。
手机底栏为本项目自写 `client/src/components/Shell/mobile-nav.tsx`（上游无对应实现），四项入口 + 「今天｜全部待办」常驻切换 + safe-area 内边距。

## 4. 仅参考交互（未引入代码）

| 上游 | 参考点 | 本项目落点 | 落点方式 |
| --- | --- | --- | --- |
| Kaneo v2.50.0 | 项目内列表/看板切换、任务属性右栏、移动端任务页 | `client/src/components/Project/project-tasks.tsx`、`client/src/pages/task-detail.tsx` | 自建组件，仅借鉴布局与交互顺序 |
| Memos 26.11.3 | 无标题速记、倒序时间流、快速录入 | `client/src/pages/inbox.tsx`、`client/src/components/Shell/global-add.tsx` | 自建；写入 `inbox_items` |
| Life OS `9f15f4b` `ProjectDetail.tsx` | 简介、任务、里程碑、资料同屏 | `client/src/pages/project-detail.tsx` 概览 Tab | 自建信息架构 |
| BookStack `a2228ec` | 页面模板、资料分组、修订历史 | `server/src/services/templates.ts`、`server/src/services/notes.ts`（`note_revisions`）、`client/src/pages/note.tsx` | 自建表与服务，模板为内置键值（如 `ops_playbook`） |
| Kanboard v1.2.58 | 列内在制数软上限、过量提示、进入目标列动作 | `server/src/services/projects.ts`（`columns[].overLimit`）、看板列组件 | 自建规则；进入待验收写 `delivery_at` |

## 5. 与上游的差异点（有意为之）

1. **待验收状态 7**：上游 Tududi 无此状态；本项目新增，用于「提交 → 验收 → 完成」链路。
2. **检查项随父任务级联完成**：上游只级联子任务；本项目把 `is_checklist_item` 一并处理，因为检查项属于同一任务的完成标准。
3. **同步机制自建**：`change_log` + `mutation_receipts` + `baseRevision` 三段式，未沿用上游同步实现（上游以 PWA 缓存 + 全量刷新为主）。
4. **AI 草稿协议自建**：`ai_drafts` + `schemaVersion=1` + `proposals[]` + 内容哈希去重，通过 MCP over HTTP 暴露；未复用上游 MCP 实现。
5. **嵌入式 PostgreSQL**仅用于开发/测试；生产要求独立 PostgreSQL。
