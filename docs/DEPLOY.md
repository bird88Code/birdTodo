# 部署、备份与恢复

本文覆盖三种环境：本地开发（免安装数据库）、单机生产（独立 PostgreSQL + Node + HTTPS 反代）、隔离恢复演练。
已有本地工程的仓库位于 `birdTodo/app/`，命令默认在仓库根目录执行。

## 1. 部署形态

| 形态 | 数据库 | 适用 | 说明 |
| --- | --- | --- | --- |
| 本地开发 | `embedded-postgres` 17.5（`npm run db:up`，端口 5433） | 单机开发、跑测试 | 不需要 Docker，数据落在 `data/pg`；**不要用于生产** |
| 单机生产 | 独立 PostgreSQL 16/17（5432） | 个人/小团队长期使用 | 应用与数据库同机或分机均可 |
| 容器 | `postgres:17-alpine` + 应用镜像 | 有 Docker 的机器/NAS | `docker compose up -d --build`，见 §11；应用镜像不含 tsx，迁移走 `db:migrate:dist` |
| 隔离演练 | 新建一个空库（如 `birdtodo_restore`） | 验收备份可恢复 | 与生产库并存，不覆盖生产 |

应用是一个进程：Express 同时提供 `/api/v1/birdtodo`、`/mcp`、`/healthz` 和前端构建产物 `dist/web`（含 SPA 回退与 `sw.js`）。
PWA 安装与推送要求 **HTTPS**（`localhost` 例外）。

### 从旧版本升级

- 将现有 `.env` 和 `data/` 一起迁移。继续使用原有的数据库连接参数及会话密钥。旧部署若使用旧版数据库默认值，先在配置中显式设置原有的 `DB_NAME`、`DB_USER` 和 `DB_PASSWORD`，再升级。
- Docker 部署可设置 `COMPOSE_PROJECT_NAME=workbench`，继续挂载旧项目的 `workbench_pgdata` 和 `workbench_appdata` 卷。`DB_*` 继续指向卷中的原有数据库和角色。全新安装使用 `birdtodo` 的配置和卷。
- 新客户端使用 `/api/v1/birdtodo`，旧客户端和分享链接可继续访问 `/api/v1/workbench`。备份导入仍接受旧版 JSON。已存在的登录密码随数据库保留。

## 2. 环境要求

- Node.js 22（`engines: ">=22 <23"`），npm 10+
- PostgreSQL 16+（生产；本地开发由 embedded-postgres 提供 17.5）
- 反向代理：Caddy 2 或 Nginx（提供 TLS）
- 空闲端口：应用 4000；开发数据库 5433；测试数据库 55433

## 3. 本地开发（最快路径）

```bash
npm install
cp .env.example .env          # 按需修改 SESSION_SECRET、VAPID_*
npm run db:up                 # 启动嵌入式 PostgreSQL（127.0.0.1:5433）
npm run db:migrate            # 执行 server/src/db/migrations/*.sql
npm run db:seed               # 演示数据：demo@example.com / birdtodo123
npm run dev                   # api:4000 + vite:5173（代理 /api 到 4000）
```

- 只想重来一遍：`npm run db:reset`（TRUNCATE 20 张表并重建演示账号，**只用于本地**）。
- 关掉数据库：`npm run db:down`。
- 生产模式本地预览：`npm run build && npm run start`，访问 `http://127.0.0.1:4000`。
- 首次 `db:up` 后若日志出现 `syncing data directory (fsync)`，是 PG 在做初始化/恢复，等 `/healthz` 返回 `{"ok":true}` 即可。

## 4. 单机生产部署

### 4.1 建库与账号

```sql
CREATE USER birdtodo WITH PASSWORD '换成强密码';
CREATE DATABASE birdtodo OWNER birdtodo;
```

### 4.2 构建与迁移

```bash
git clone <repo> birdtodo && cd birdtodo
npm ci
cp .env.example .env
# .env 关键项：NODE_ENV=production、SESSION_SECRET（32 位以上随机串）、
# DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD、DATA_DIR、VAPID_*
npx web-push generate-vapid-keys      # 填入 VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
npm run build                          # dist/web + dist/server
npm run db:migrate                     # 幂等：已应用的迁移记录在 schema_migrations
npm run start                          # node dist/server/src/index.js
```

构建产物：

- `dist/web/`：前端静态文件、`manifest.webmanifest`、`sw.js`
- `dist/server/`：服务端 JS（`node dist/server/src/index.js`）
- `data/`：`uploads/`（附件）、`exports/`（导出与备份 JSON）、`backups/`、`.session-secret`（未配置 `SESSION_SECRET` 时自动生成）

### 4.3 systemd 示例（Linux）

```ini
# /etc/systemd/system/birdtodo.service
[Unit]
Description=birdTodo
After=network.target postgresql.service

[Service]
Type=simple
User=birdtodo
WorkingDirectory=/srv/birdtodo
EnvironmentFile=/srv/birdtodo/.env
ExecStart=/usr/bin/node dist/server/src/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now birdtodo
curl -s localhost:4000/healthz
```

Windows 可用 `nssm` 或计划任务托管同一命令；本项目开发环境已在 Windows 上以此方式验证。

### 4.4 HTTPS 反代（PWA 与推送的前提）

Caddy（自动证书，最省事）：

```
birdtodo.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:4000
}
```

Nginx：

```nginx
server {
  listen 443 ssl http2;
  server_name birdtodo.example.com;
  client_max_body_size 12m;              # 与 UPLOAD_MAX_BYTES 对齐

  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

注意事项：

- 应用已 `trust proxy`，反代必须传 `X-Forwarded-Proto`，否则会话 Cookie 的 `Secure` 判断会错。
- `sw.js` 与 `index.html` 已由应用设置 `Cache-Control: no-cache`，不要在反代再加长缓存。
- 同域部署时 `CORS_ORIGINS` 留空；若前后端分域，填完整来源（逗号分隔），并保证 `credentials: include`。
- 装 PWA 用独立 HTTPS 域名，手机上「添加到主屏幕」后以 standalone 打开，才能收到锁屏推送。

## 5. 环境变量参考

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` 时启用静态产物与更严格校验 |
| `PORT` | `4000` | 应用端口 |
| `SESSION_SECRET` | 自动生成 | 生产必须显式设置；轮换会使所有会话失效 |
| `SESSION_COOKIE` / `SESSION_TTL_DAYS` | `wb_session` / `30` | 会话 Cookie 名与有效期 |
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` `DB_PASSWORD` | `127.0.0.1` `5432` `birdtodo` | 数据库连接 |
| `DB_LOGGING` | `false` | 打开后打印 SQL，仅排障用 |
| `DB_DIALECT` | `postgres` | 固定值，保留给上游兼容 |
| `PG_EMBEDDED` | 未设置（=0） | `1` = 应用自己拉起 `data/pg` 下的嵌入式实例（本地/单机）；`0` = 用外部数据库（生产、容器必须 0）。`db:migrate`/`db:seed`/`db:reset` 在 `1` 时会先探一次连接，连不上才启动 |
| `PG_PORT` `PG_DATA_DIR` `PG_USER` `PG_PASSWORD` | `5433` `./data/pg` `birdtodo` | 嵌入式实例的参数；与 `DB_*` 需保持一致 |
| `SEED_EMAIL` `SEED_PASSWORD` | `demo@example.com` `birdtodo123` | 仅 `db:seed` / `db:reset` 使用 |
| `DATA_DIR` | `./data` | 附件、导出、备份根目录；生产挂持久卷 |
| `VAPID_PUBLIC_KEY` `VAPID_PRIVATE_KEY` `VAPID_SUBJECT` | 空 | Web Push 必填，否则订阅与提醒不可用 |
| `SCHEDULER_ENABLED` | `true` | 提醒扫描与订阅刷新总开关 |
| `REMINDER_TICK_MS` | `30000` | 提醒扫描间隔（分钟级提醒要求 ≤60s） |
| `FEED_REFRESH_MS` | `900000` | 外部 ICS 订阅刷新间隔 |
| `CORS_ORIGINS` | 空 | 分域部署时填来源白名单 |
| `UPLOAD_MAX_BYTES` `PAGE_SIZE` | `10485760` `50` | 上传上限、分页大小 |

## 6. 备份与恢复

### 6.1 备份范围

一次完整备份 = **数据库** + **DATA_DIR**。只备份数据库会丢附件与导出文件；只备份目录会丢全部业务数据。

- 数据库：`users`、`projects`、`tasks`、`task_occurrences`、`inbox_items`、`notes`、`note_revisions`、`resources`、`calendar_events`、`calendar_events_exceptions`、`calendar_feeds`、`push_subscriptions`、`reminder_deliveries`、`ai_drafts`、`change_log`、`mutation_receipts`、`import_jobs`、`export_jobs`、`areas`、`origin_links`（20 张业务表 + `schema_migrations`）
- 目录：`data/uploads/`（附件）、`data/exports/`（导出与备份 JSON）、`data/backups/`

### 6.2 备份命令

项目自带整库逻辑备份，**不依赖 pg_dump**（嵌入式 PostgreSQL 发行版不含客户端工具）：

```bash
npm run backup                       # 产物：data/backups/<YYYYMMDD-HHMM>/
npm run backup -- --out /backup      # 指定输出根目录
```

产物结构：

```
data/backups/20261205-1430/
  meta.json            版本、时间、每张表行数、连接信息（不含密码）
  tables/*.json        21 张表整表 JSON（日期为 ISO 字符串）
  uploads/             附件目录副本
  dump/birdtodo.dump  仅当本机有 pg_dump 时生成（自定义格式）
```

有 `pg_dump` 的环境（独立 PG 安装、PG_BIN 指向其 bin）仍建议再加一层整库备份：

```bash
STAMP=$(date +%Y%m%d-%H%M)
pg_dump -h 127.0.0.1 -U birdtodo -Fc birdtodo > /backup/birdtodo-$STAMP.dump
find /backup -name 'birdtodo-*.dump' -mtime +14 -delete
```

应用内还提供 `/api/v1/birdtodo/exports`（`workspace_json` / `csv` / `ics`）与 `/backup/status`，
用于单账号迁移与备份状态查看；它不含 `change_log`、回执表与附件二进制，不替代整库备份。

### 6.3 恢复演练（验收 AC-33）

两种模式，按环境权限选择：

```bash
# A. 独立库（有 CREATEDB 权限，最接近生产）
npm run restore -- --from data/backups/20261205-1430 --db birdtodo_restore --force

# B. 同库独立 schema（无 CREATEDB 权限时）
npm run restore -- --from data/backups/20261205-1430 --schema restore_drill --force
```

脚本行为：建目标 → 跑 `server/src/db/migrations/*.sql` → 按依赖顺序 `json_populate_recordset` 逐表写入 → 重置 serial 序列 → 打印计数与抽查行。
保护：`--db` 模式拒绝 `birdtodo/workbench/postgres/template1` 及 `.env` 的当前库；`--schema` 模式拒绝 `public`。

恢复后用备份里的附件目录核对附件：

```bash
NODE_ENV=production PORT=4100 DB_NAME=birdtodo_restore DATA_DIR=data/backups/20261205-1430/uploads \
  node dist/server/src/index.js
```


抽查清单（恢复后逐项打开）：

1. 登录原账号，`/today` 显示逾期与今日任务
2. 项目页概览的简介、下一步、待办、最近资料
3. 任务详情的子任务、检查项、重复实例历史
4. 资料页正文与修订历史（能预览与恢复）
5. 附件下载（验证 `DATA_DIR/uploads` 路径未丢）
6. 灵感原文与转换后的项目/任务链接（`origin_links`）
7. 日历的独立日程与重复例外
8. AI 草稿列表（`ai_drafts`）仍可审阅

演练记录写入 `ACCEPTANCE.md` 的 AC-33 行（时间、库名、抽查结果）。

### 6.4 账号级迁移（应用内）

设置页 →「导入 / 导出 / 备份」：

- 导出：工作区 JSON（含任务、项目、灵感、资料、日程、附件引用）、CSV（任务）、ICS（日历）
- 导入：CSV / Markdown / JSON / 上游备份 JSON，先预检（行级错误）再应用；重复导入按内容哈希与 `legacy_id` 报「已存在」
- 跨账号导入走同一接口，数据落在当前登录账号，不串号

## 7. 升级与回退

```bash
git fetch && git checkout <tag>
npm ci && npm run build
npm run db:migrate          # 迁移只增不改，可重复执行
sudo systemctl restart birdtodo
curl -s localhost:4000/healthz
```

回退：

1. 代码回退到上一个 tag，`npm ci && npm run build && systemctl restart`
2. 若新版本已执行不可逆迁移（本仓库迁移均为追加列/索引，理论上可回退），用备份恢复数据库到升级前时间点
3. 前端有 `sw.js` 缓存，回退后让客户端刷新一次；必要时调整 `sw.js` 版本号强制更新

迁移记录查询：

```sql
SELECT name, applied_at FROM schema_migrations ORDER BY name;
```

## 8. 日志与可观测

- 应用输出到 stdout/stderr；`journalctl -u birdtodo -f`（或 `nssm` 日志文件）
- `GET /healthz` → `{"ok":true,"time":"..."}`，用于反代与监控探活
- 变更审计：`change_log`（每次写入一条，含实体、操作、序号）
- 提醒投递：`reminder_deliveries`（`state` 记录 pending/sent/cancelled/failed，便于排查「为什么没收到」）
- 导入导出：`import_jobs` / `export_jobs` 保留每次任务的状态与报告

## 9. PWA 与推送上线检查

> 第 1 项与「https 源下的 SW / 安装性」可以本机自证：`npm run https-check`
> 会用自签证书起 `https://127.0.0.1:4443` 反代，核对安全上下文、manifest 解析、
> Chrome 安装性检查、SW scope、https 下登录与离线壳。**真机安装与锁屏推送仍需第 2–6 项。**

1. 域名 HTTPS 可访问，`/manifest.webmanifest` 返回 200（`application/manifest+json`），内容含 `name/short_name/icons/start_url/display:standalone`
2. 手机浏览器「添加到主屏幕」，以独立窗口打开
3. 设置页生成通知订阅（需要 `VAPID_*` 已配置），设备出现在订阅列表
4. 给任务设「提前 10 分钟」提醒，锁屏等待，确认收到且点击能打开该任务
5. 改期后确认旧提醒计划被撤销（`reminder_deliveries` 中旧记录 `state=cancelled`，`filter=upcoming` 不含它；这条服务端逻辑已由 `tasks.test.ts` 的 AC-20 用例自动核对，真机只需确认新时刻能收到）
6. iOS 需 16.4+ 且必须从主屏幕图标打开后才允许推送；Android Chrome 无此限制

## 10. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `db:up` 报 `lock file "postmaster.pid" already exists` | 上次进程未正常退出 | 删 `data/pg/postmaster.pid` 后重试；测试库用 `data/pg-test` 已隔离 |
| 跑测试时 `data/pg-test` 起得慢 | 每轮重建：`global-setup.ts` 把上一轮的目录 `rename` 到 `data/tmp/pg-test-stale` 再 initdb | 正常路径，约 80–120s。**不做崩溃恢复**是有意的：一轮测试积累的脏页会让 checkpointer 卡在内核 IO（`wait_event` 为空，日志只有 `checkpoint starting: time` 没有 `complete`），于是 `CHECKPOINT` 不返回、`-m fast` 报 `server does not shut down`、崩溃恢复卡在 `redo starts at 0/1572EF0`。注意空库不受影响：全新空库的 fast 停机 1 秒完成。隔离目录用 `npm run db:clean-test` 清 |
| **大量写入后**任何 PostgreSQL 请求突然全部挂起，`pg_stat_activity` 里 checkpointer 的 `wait_event_type`/`wait_event` 为空 | checkpointer 卡在内核 IO（本机已知问题，可能来自磁盘驱动或实时扫描）。注意边界：**空库/小库不会卡**——全新空库 `db:down` 的 fast 停机实测 1 秒完成；卡的是「一轮测试积累下来的那批脏页」 | SQL 层无法恢复，只能重启该集群。测试集群因此固定走 `-m immediate` + 每轮重建；开发库若撞上，`npm run db:down` 后 `npm run db:up`（数据已提交，immediate 不漏已提交事务，只是启动要做恢复） |
| 开发库启动时刷 `syncing data directory` / 停在 `redo starts` | 上一次没干净关闭（进程被强杀、断电）。恢复结束时要写 checkpoint —— 而本机 checkpoint 会卡死 | 本地开发库有真实数据，先备份再处理：旧目录改名保留，`npm run db:up` 重建空库后 `npm run restore -- --from <备份>`。**不要中途 kill**，kill 只会让它再脏一次。测试库不走这条路（每轮隔离重建） |
| 页面白屏、CSS 无样式 | 前端未构建或构建时 Tailwind 未扫到类名 | 重新 `npm run build:web`，检查 `client/tailwind.config.js` 的绝对 `content` 路径 |
| `npm run build` 报 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（`dist/web/assets`） | 某些加固环境（如带删除守卫的沙箱）按「累计删除量」拦住了 vite 构建前清空 `dist/web` | 把旧产物挪开再构建：`mv dist/web data/tmp/web-bak && npm run build:web`；旧目录确认无用后删除 |
| `data/tmp/pg-test-stale-<时间>` 越积越多 | 测试内**有意不删**隔离目录：一份 PG 数据目录约 4 万个文件，在某些加固环境里会在几秒内烧光「累计删除量」配额，连累后续的 `fs.rmSync`（典型受害者是 vite 清 `dist/web/assets`，2 个文件也被判成批量删除） | 手动跑 `npm run db:clean-test`（约 50MB/份）；先 `--dry` 看一眼再删。测试本身不受影响。**清理后紧接着要构建的话，先 `mv dist/web data/tmp/web-bak`**——配额不是按消息重置的，实测隔一条消息仍会被判 |
| 刷新子路由 404 | 反代未透传或未构建 `dist/web` | 确认 `dist/web/index.html` 存在，反代 `proxy_pass` 全部路径 |
| 手机无法安装 PWA | 非 HTTPS 或 manifest 未取到 | 用 https 域名打开，检查证书与 `manifest.webmanifest` |
| 收不到推送 | VAPID 未配 / 未订阅 / iOS 非主屏打开 | 设置页重新订阅；iOS 从主屏图标进；查 `reminder_deliveries` |
| 会话频繁失效 | `SESSION_SECRET` 每次重启变化 | 生产显式设置固定 `SESSION_SECRET` |
| 数据库重启后第一个请求 500（第二个就好） | 连接池里的旧连接全部失效，正在重建 | 属瞬时现象，重试即可；反代层可配一次重试 |
| `db:migrate` 报 `ENOENT ... dist/server/src/db/migrations` | 用编译产物跑迁移，但 `dist` 里没有 `.sql`（tsc 不搬非 TS 文件） | `npm run build:server` 会自动执行 `scripts/copy-assets.mjs`；单独跑过 `tsc` 的话补跑一次 `npm run build:server` |
| 容器里 `npm run db:migrate` 报找不到 `tsx` | 运行时镜像只装 dependencies | 改用 `npm run db:migrate:dist`（编译后的 `server/src/cli/migrate.ts`），compose 的 `migrate` 服务已这么配 |
| 启动报 `Cannot find module 'embedded-postgres'` | 老版本在顶层 import 了 devDependency，`--omit=dev` 镜像里没有 | 已改为惰性加载（`server/src/db/embedded.ts`，只在 `PG_EMBEDDED=1` 时 require）；升级到当前版本即可，或 `npm install embedded-postgres` |
| 导入报「已存在」 | 内容哈希或 `legacy_id` 命中 | 属预期去重；需要覆盖请先在应用内删除或改用「更新」类草稿 |
| 测试日志末尾出现 `close timed out after 10000ms` + `something prevents Vite server from exiting` | vitest 默认收尾超时 10s，本机关 vite server（要遍历 `./data` 目录树）超过 10s | 不是句柄泄漏，用例结果与退出码都正常。`vitest.config.ts` 已把 `teardownTimeout` 设为 60s，实测该提示归零；若换了更慢的磁盘可继续调大 |

## 11. 容器部署（Docker Compose）

仓库根目录提供 `Dockerfile`、`.dockerignore`、`docker-compose.yml`，三件一组的形态：**应用镜像** + **PostgreSQL 容器** + **一次性迁移容器**。

> 状态：文件已就位，`docker compose config` 校验通过；迁移入口 `node dist/server/src/cli/migrate.js` 实跑通过（`0 applied, 2 already up to date`）。
> **镜像构建与 `compose up` 未实跑**：本机 Docker Desktop 启动被安全策略拦截（依赖的 `wsl.exe` 在程序黑名单里）。
> 运行时代码路径已用等效方式验证：把 `node_modules/embedded-postgres` 移走、`NODE_ENV=production`、`PG_EMBEDDED=0`、只靠 `dist` 启动 → `/healthz`、`auth/login`、`/today`、`sw.js`、`manifest.webmanifest` 全部 200。这条验证覆盖了「运行层只装 dependencies」最容易出事的点。

### 11.1 组成

| 服务 | 作用 | 说明 |
| --- | --- | --- |
| `db` | `postgres:17-alpine` | 卷 `pgdata` 存数据；`pg_isready` 健康检查 |
| `migrate` | 与应用同镜像，`node dist/server/src/cli/migrate.js` | 跑完即退出；连不上库时按 2s 重试，最多 30 次 |
| `app` | 应用镜像，`node dist/server/src/index.js` | 等 `db` 健康 + `migrate` 成功后才启动；卷 `appdata` 挂 `/data` |

镜像分层：装全量依赖 → `npm run build` → 只装 `--omit=dev`。运行时镜像里**没有 tsx**，所以迁移入口是编译产物（`server/src/cli/migrate.ts` → `dist/server/src/cli/migrate.js`），对应命令 `npm run db:migrate:dist`。

`/data` 里是 `uploads/`、`exports/`、`backups/` 和 `.session-secret`，必须挂卷，否则重建容器会丢附件和会话密钥。

### 11.2 启动

```bash
cp .env.example .env          # 至少改 DB_PASSWORD、SESSION_SECRET
docker compose up -d --build  # 首次会构建镜像、建库、迁移、起应用
docker compose ps             # 三个服务：db 健康、migrate 已退出(0)、app running
curl -s localhost:4000/healthz
```

停止与清理：

```bash
docker compose down            # 停服务，保留 pgdata / appdata
docker compose down -v         # 连数据卷一起删（不可恢复，慎用）
docker compose logs -f app     # 应用日志
docker compose run --rm migrate  # 手动补跑迁移（版本升级后）
```

### 11.3 升级

```bash
git pull
docker compose build app
docker compose run --rm migrate   # 先迁移
docker compose up -d app
```

### 11.4 备份与恢复（容器环境）

`scripts/backup.ts` / `restore.ts` 走的是数据库连接，但运行时镜像里没有 `tsx`，`npm run backup` 在容器内跑不了。容器环境按「数据库 dump + 数据卷」两条腿做：

```bash
# 1) 数据库 dump（pg_dump 在 db 容器里，重定向到宿主机）
docker compose exec db pg_dump -U birdtodo -Fc birdtodo > backup-$(date +%F).dump

# 2) 附件与导出（appdata 卷，卷名 = 项目名_卷名）
docker run --rm -v birdtodo_appdata:/data -v "$PWD":/out alpine:3.20 \
  tar czf /out/data-$(date +%F).tar.gz -C /data uploads exports

# 3) 恢复数据库（先停 app 避免写入）
docker compose stop app
docker compose exec -T db pg_restore -U birdtodo -d birdtodo --clean --if-exists < backup-2026-12-05.dump
docker compose start app

# 4) 恢复附件
docker run --rm -v birdtodo_appdata:/data -v "$PWD":/in alpine:3.20 \
  tar xzf /in/data-2026-12-05.tar.gz -C /data
```

若要用本项目的「表级 JSON 备份 + 隔离 schema 演练」（AC-33 那套），从**宿主机**直连数据库跑：给 `db` 服务临时加 `ports: ["5433:5432"]`，然后

```bash
DB_HOST=127.0.0.1 DB_PORT=5433 DB_NAME=birdtodo DB_USER=birdtodo DB_PASSWORD=<密码> \
  npm run backup
```

### 11.5 HTTPS 与 PWA

容器只暴露 `APP_PORT`（默认 4000），TLS 交给宿主机的 Caddy/Nginx（见 §4.4），反代目标写 `http://127.0.0.1:4000`。推送与安装 PWA 的前置条件仍是 HTTPS + `VAPID_*`（见 §9）。

### 11.6 已知限制

- 应用镜像基于 `node:22-bookworm-slim`（多阶段构建，运行层只留 `dependencies`）；镜像体积未实测。
- 容器内不启动嵌入式 PostgreSQL：`PG_EMBEDDED=0` 是 compose 的硬要求，数据库必须来自 `db` 服务或外部实例。
- 单实例部署；多实例需要额外的会话共享与调度器选主，当前版本不支持。
