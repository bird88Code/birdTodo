# 第三方来源与许可清单

本文件记录《副业工作台》实际复用、参考与依赖的第三方代码，对应规格第 2 节与验收编号 AC-01、AC-34。
核对时间：2026-12-05。所有上游证据保存在 `.workbuddy/upstream/`（原始文件副本）。

---

## 1. 结论先行

| 项目 | 结论 |
| --- | --- |
| tududi v2.1.6 | **未复制其源码**。只沿用其数据模型与字段语义（任务状态整数编码、`start_date`/`due_date`/`recurrence_*` 等），按本仓库独立实现。因此 ISC 与 MIT 声明不一致的问题不构成本仓库的复用风险。差异仍有记录，见第 2 节。 |
| shadcn/ui `sidebar-07` | **直接复用并适配**，MIT。文件清单与改动见第 3 节。 |
| Super Productivity v20.2.0 | 备选底座，`package.json` 声明 `MIT`（已存证）。本次未采用，仅作备选记录。 |
| Kaneo / Memos / Life OS / BookStack / Kanboard | **只参考交互与信息架构，未复制源码**。见第 4 节。 |

---

## 2. Tududi 许可差异的核对与处置（AC-01）

**观察到的事实**（证据文件）：

- `https://github.com/chrisvel/tududi` 标签 `v2.1.6` 的根 `LICENSE`：MIT License，`Copyright 2024, 2025 Tududi Developers`（`.workbuddy/upstream/tududi_LICENSE`）。
- 同一标签的 `package.json`：`"version": "v2.1.6"`，`"license": "ISC"`（`.workbuddy/upstream/tududi_package.json` 第 65 行）。

**差异性质**：同一仓库两处声明不一致（根许可证文件 MIT vs 包声明 ISC）。按 MIT 与 ISC 的条款，二者都允许商用与闭源分发，但要求的版权声明文本不同。差异本身无法从仓库内自证哪个优先。

**处置方式**：

1. 不整仓 fork，也不复制 Tududi 源文件，避免把许可证歧义带进本仓库。
2. 仅沿用其**数据语义**（字段名、整数状态编码、重复规则、日历事件字段、收件箱转换模型），这些属于功能事实，按本项目代码独立实现；对照记录见 `docs/UPSTREAM_MAPPING.md`。
3. 若后续确实需要复制 Tududi 代码，必须先向其维护者确认许可归属，并在本文件补充固定提交、文件清单与许可原文，才可合入。

**备选路线**：`super-productivity/super-productivity` v20.2.0，`package.json` 声明 `MIT`（`.workbuddy/upstream/sp_package.json`）。若 Tududi 路线被否决，可按规格切换到该底座，数据映射表已预留字段别名（见 `server/src/services/io.ts` 的 `FIELD_ALIASES`）。

---

## 3. 直接复用：shadcn/ui `sidebar-07`（MIT）

- 仓库：`https://github.com/shadcn-ui/ui`
- 固定提交：`f171c8ffcd10316e1133fc176d5c67cbe862c03c`
- 许可：MIT（`LICENSE.md`）
- 模板目录：`apps/v4/registry/new-york-v4/blocks/sidebar-07`

复用文件与落点：

| 上游文件 | 本项目文件 | 改动 |
| --- | --- | --- |
| `blocks/sidebar-07/page.tsx` | `client/src/components/Shell/app-sidebar.tsx` | 演示路由换成 React Router `Outlet`；四个主入口换成「今天 / 日历 / 灵感 / 项目」；固定项目来自账号数据；保留 `SidebarProvider` / `SidebarInset` / `collapsible="icon"` / `SidebarRail`。 |
| `blocks/sidebar-07/components/app-sidebar.tsx` | 同上 | 品牌、用户菜单、固定项目区按本项目改造。 |
| `blocks/sidebar-07/components/nav-main.tsx` | `client/src/components/Shell/nav-main.tsx` | 链接改为 `NavLink`，活动态由当前路由驱动，保留 `Collapsible` 子项。 |
| `blocks/sidebar-07/components/nav-projects.tsx` | `client/src/components/Shell/nav-projects.tsx` | 固定项目来自 `/projects?pinnedOnly=true`；折叠态用 `DropdownMenu` 保留入口；新增取消固定。 |
| `blocks/sidebar-07/components/nav-user.tsx`、`team-switcher.tsx` | `client/src/components/Shell/nav-user.tsx` | 示例团队数据换成真实账号、同步状态、设置与回收站入口。 |
| `ui/*.tsx`（21 个基础组件） | `client/src/components/ui/` | 仅改导入路径；另把上游的 Tailwind v4 专有写法（`w-(--sidebar-width)`、`outline-hidden`、`shadow-xs`、`field-sizing-content`）改写为 Tailwind 3 等价语法，见第 5 节。 |

新增的适配层：

- `client/src/lib/radix-ui.ts`：上游用单一 `radix-ui` 包名，本项目按规格使用独立 `@radix-ui/react-*` 包，此处做同名映射（含 `Slot.Root`）。
- `client/tailwind.config.js`：补 `sidebar` 颜色令牌与 `tailwindcss-animate` 插件，使上游的 `data-[state=open]:animate-in` 等类生效。

---

## 4. 仅参考、未复制源码的上游

| 仓库 | 固定版本/提交 | 参考内容 | 本项目落点 |
| --- | --- | --- | --- |
| `github.com/usekaneo/kaneo` | v2.50.0 | 项目页列表/看板视图切换、任务属性面板、移动端任务操作 | `client/src/components/Project/project-tasks.tsx`、`client/src/pages/task-detail.tsx` |
| `github.com/usememos/memos` | 26.11.3 | 无标题速记、倒序时间流、快速录入 | `client/src/pages/inbox.tsx`、`client/src/components/Shell/global-add.tsx` |
| `github.com/J0hnWIcks/life-os` | `9f15f4b` | 项目页「简介 + 任务 + 资料 + 里程碑」同屏信息架构 | `client/src/pages/project-detail.tsx` |
| `github.com/BookStackApp/BookStack` | `a2228ec` | 资料模板、分组、修订历史与恢复 | `server/src/services/templates.ts`、`server/src/services/notes.ts`、`client/src/pages/note.tsx` |
| `github.com/kanboard/kanboard` | v1.2.58 | 列内在制数、超量提示、进入列时记录动作 | `server/src/services/projects.ts` 的 `projectBoard`、`services/tasks.ts` 的 `in_review` 分支 |
| `github.com/chrisvel/tududi` | v2.1.6 | 任务状态整数编码、日期字段语义、重复规则、收件箱转换模型、路由命名 | `server/src/db/migrations/001_init.sql`、`server/src/serializers.ts`、`docs/UPSTREAM_MAPPING.md` |

以上均未复制源码；品牌、示例头像与示例数据为本项目自建。

---

## 5. 依赖包许可（按 `node_modules/*/package.json` 声明）

| 包 | 版本 | 声明的许可证 |
| --- | --- | --- |
| react | 18.3.1 | MIT |
| react-dom | 18.3.1 | MIT |
| react-router-dom | 6.30.6 | MIT |
| express | 4.22.3 | MIT |
| sequelize | 6.37.8 | MIT |
| pg | 8.23.1 | MIT |
| jsonwebtoken | 9.0.3 | MIT |
| bcryptjs | 2.4.3 | MIT |
| cookie-parser | 1.4.7 | MIT |
| cors | 2.8.6 | MIT |
| multer | 1.4.5-lts.2 | MIT |
| web-push | 3.6.7 | MIT |
| ical.js | 2.2.1 | MPL-2.0 |
| dayjs | 1.11.23 | MIT |
| date-fns | 3.6.0 | MIT |
| zod | 3.24.1 | MIT |
| nanoid | 3.3.20 | MIT |
| marked | 14.1.4 | MIT |
| dompurify | 3.5.1 | MPL-2.0 OR Apache-2.0 |
| lucide-react | 0.468.0 | ISC |
| class-variance-authority | 0.7.1 | Apache-2.0 |
| clsx | 2.1.1 | MIT |
| tailwind-merge | 2.6.2 | MIT |
| @radix-ui/react-* | 1.2.x–2.4.x | MIT |
| tailwindcss | 3.4.19 | MIT |
| tailwindcss-animate | 1.0.7 | MIT |
| autoprefixer | 10.7.1 | MIT |
| postcss | 8.5.34 | MIT |
| vite | 5.4.21 | MIT |
| typescript | 5.9.3 | Apache-2.0 |
| tsx | 4.23.15 | MIT |
| vitest | 2.1.9 | MIT |
| supertest | 7.3.2 | MIT |
| jsdom | 25.0.1 | MIT |
| concurrently | 9.2.5 | MIT |
| embedded-postgres | 17.5.0-beta.15 | MIT |

说明：

- `ical.js` 与 `dompurify` 分别是 MPL-2.0 / 双许可。本项目以未修改的依赖形式调用，未修改其源码；分发二进制时需保留其许可文本。
- 生产依赖中不含 GPL/AGPL 组件。

---

## 6. 发布前动作

1. 若改变依赖版本，重新运行本文件的许可提取步骤（读取 `node_modules/*/package.json` 的 `license` 字段）。
2. 若新增直接复用的上游源码，必须在本文件登记仓库、固定提交、文件、改动与许可原文位置。
3. `THIRD_PARTY_NOTICES.md` 随构建产物一起发布，放在站点可访问的 `docs/` 目录或应用「设置」页的链接中。
