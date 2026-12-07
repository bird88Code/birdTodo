# 玄鸟待办 1.0.0 多端发布验收记录

对应 `docs/TAURI_RELEASE_PLAN.md` 的验收清单（BT-01 ~ BT-10）。产品版本 `1.0.0`，渠道 `prod`，构建标识 `83d5c96-20261206T100031`。

## 版本与产物

| 项目 | 值 |
| --- | --- |
| 提交 | `83d5c9625318377937bd0c53112290f935c563c0`（工作区有未提交改动，清单里 `dirty: true`） |
| 版本 / 渠道 | 1.0.0 / prod |
| 接口地址 | `https://birdtodo.bird88.cn` |
| 前端摘要 | `sha256:12e978c0bbcfea15c7f0443bcf455e2a9ccbba00025f8af1fab277ec8e8d9d88`（12 个文件） |
| 发布清单 | `release/birdTodo-1.0.0-release.json` |

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `release/birdTodo-1.0.0-win-x64-setup.exe` | 2 657 915 B | `48a43ec6b099a4e12eb57811020155ea3651b39348e0047fc503b1a2c2b9397c` |
| `release/birdTodo-1.0.0-android-arm64.apk` | 10 618 390 B | `1a51430b416176e914ef01dd6b43485381f6861688cef3312d067dd089b7d4d0` |
| `release/birdTodo-1.0.0-web.tar.gz` | 217 131 B | `209436fd929f391d42f3661c788635c1b654a4fe394772014285ed849955d1da` |

三份产物的 `webDigest` 完全一致，均来自同一次 `npm run build:web`。

## 构建环境

| 项目 | 值 |
| --- | --- |
| 系统 | Windows 11 专业版 10.0.26200 |
| Node | v22.23.2 |
| Rust | 1.100.1（`aarch64-linux-android` 等四个 target 已装） |
| MSVC / Windows SDK | 14.44.35207 / 10.0.26100 |
| JDK | Temurin 17.0.21.1 |
| Android SDK / NDK | platform 37、build-tools 36.0.0 / r27c (27.2.12479018) |
| WebView2 运行时 | 158.0.4370.61 |
| Gradle / AGP | 9.9.2 / 9.5.2 |
| 构建日志 | `.build/package-all.log`、`.build/windows-build.log`、`.build/android-build.log` |

## 逐条结果

### BT-01 一次构建　通过

`node scripts/package/cli.mjs all --version 1.0.0 --channel prod` 只调用一次 `build:web`，网页归档、Windows、Android 依次消费同一份 `dist/web`，前后各校验清单。三份产物清单里的 `webDigest`、`version`、`buildId` 一致；安装版 `runtime_info` 返回 `buildId=83d5c96-20261206T100031`，与 `release/*.json` 相同。

### BT-02 安装启动　Windows 通过；Android 未执行（无设备）

- 正式包 `birdTodo-1.0.0-win-x64-setup.exe` 在 Windows 11 x64 上 `currentUser` 静默安装成功，落地 `%LOCALAPPDATA%\玄鸟待办\birdtodo.exe`，开始菜单出现「玄鸟待办」快捷方式，窗口标题、图标、最小化/最大化正常，安装目录无残留测试包。
- 应用名与图标：APK `aapt2 dump badging` 显示 `application-label:'玄鸟待办'`、`launchable-activity: cn.bird88.birdtodo.MainActivity`。
- Android 未在真机/模拟器启动：本机没有连接设备（`adb devices` 为空），且交付物只含 `arm64-v8a`，x86_64 模拟器无法安装 arm64 原生库。此项需真机补测（见待补项）。

### BT-03 页面回归　Windows 与网页通过；Android 未执行

安装版（测试渠道包，指向 `http://127.0.0.1:4000`）和网页版（`127.0.0.1:5173`）各自走完：今天 / 全部待办 / 日历 / 灵感 / 项目 / 设置，进入任务详情、项目详情后返回。两侧都正常出数据、无控制台异常。

- 安装版用 HashRouter（`http://tauri.localhost/#/today`），直达链接 `#/task/<uid>` 刷新后仍能打开。
- 网页用 BrowserRouter，`/tasks`、`/settings` 直达刷新正常；Service Worker 已注册（`navigator.serviceWorker.controller === true`，`sw.js` scope 为站点根）。
- 窄屏（756×480）宽屏（1440×900）都验过：网页在窄屏是底栏 + 顶部切换；安装版窗口 1280×800 侧栏正常。
- 界面文字没有溢出组件（截图见 `.build/shots/`）。

### BT-04 三端同步　两客户端通过；Android 侧未执行

网页新建「验收：跨端同步任务」→ Windows 打开同一条（`t_1f3248b618764055a7`）把排期改成 2026-12-08 保存 → 网页刷新显示 12-08 → 网页勾选完成 → Windows 重新加载显示「版本 3」「完成 2026/12/6 17:51:51」。同一 UID、同一最终状态，日历与项目派生视图一致。第三端（Android）未参与。

### BT-05 断网续作　通过（Windows）

停掉 API 进程模拟断网：页面顶部显示「离线」，已访问页面用 IndexedDB 缓存渲染（今天 6 项、全部待办 8 条都能看到）。离线新建「离线补传：断网新建」，落到 `workbench` 库 `queue`（1 条 `task.create`）。完全退出进程后重启，队列仍在。恢复 API 并重新加载后队列自动清空，服务端只有一条同名任务（`t_2193efcf101246c4ab`），没有重复提交。

未覆盖：`sync/mutations` 的版本冲突分支（需要一个客户端持有旧 revision 同时另一客户端写入）本轮没有构造，冲突面板的 UI 只做了代码走查。

### BT-06 会话隔离　部分通过

- 关闭重开：令牌存 DPAPI 文件，重开直接进「今天」，不需要重新登录。
- 断网与 401 可区分：断网时顶部「离线」、同步按钮文案改为「离线」；401 走 `onSessionExpired` 清令牌回登录页（代码路径）。
- 账号切换/退出清缓存作用域与原生提醒（`clearCacheScope` + `clearNativeReminders`）只做了代码走查，没有第二个账号实测旧数据是否彻底隔离。

### BT-07 文件　部分通过

- 导出写盘链路实测：调用 `save_export_file(path, dataBase64)` 写出 UTF-8 文本，中文内容正确。
- CSV 导出：`POST /exports {kind:'tasks_csv'}` → 轮询到 `done` → 下载 200，带 BOM、表头 `uid,name,status,priority,start,due,project,tags,note`。
- ICS 导出 `GET /calendar/export` 返回 `text/calendar`；ICS 导入 `POST /imports {kind:'events_ics'}` 返回 201。
- 系统保存/打开对话框（`dialog.save` / `dialog.open`）本身没有自动化点选，需要人工点一次确认。

### BT-08 提醒　Windows 通过；Android 未执行

任务设「指定时刻」17:57，保存后服务端 `/reminders?filter=upcoming` 出现该条（`fireAt=2026-12-06T09:57:00Z`）。17:57:01 Windows 通知中心记录到该应用的新通知（`LastNotificationAddedTime=134410246210291970` → `2026-12-06 17:57:01`），与计划时间一致（延迟 1 秒）。系统通知权限状态 `granted`。

未覆盖：通知点击回跳定位（`take_opened` 只做了代码走查）、改期后旧计划取消的实测、Android 锁屏提醒。

### BT-09 覆盖升级　Windows 通过安装覆盖；Android 未执行

同一 `installer` 重复安装正式包成功（`currentUser` 模式覆盖 `%LOCALAPPDATA%\玄鸟待办`）。测试包与正式包用不同 identifier，互不覆盖。Android 覆盖升级需要同一张证书，本轮是 debug 签名，正式升级链未建立。

未覆盖：带离线队列的跨版本升级（需要在旧版本留队列再装新版本）。

### BT-10 网页与服务端兼容　通过

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过（server + client） |
| `npm run lint:whitespace` | 通过 |
| `npm run test:ui` | 3 个文件 / 16 用例通过 |
| `npm run test:api` | 5 个文件 / 48 用例通过 |
| 网页 UI 冒烟 | 登录、今天、全部待办、日历、灵感、项目、设置、任务详情均正常，Service Worker 正常注册 |

网页产物即 `dist/web`（已打进 `-web.tar.gz`），`npm run build:web` 退出码 0。

## 与计划的偏差

1. **Android 运行期验收没有执行**：本机无 Android 设备，模拟器无法运行 arm64 包。APK 的静态检查（包名、版本、minSdk 24、targetSdk 37、只含 `arm64-v8a`、Manifest 权限、通知渠道代码、AlarmManager 代码）都做了，但安装、启动、返回键、提醒、覆盖升级都缺实测证据。
2. **Windows 未签名**：没有代码签名证书，安装包和 exe 未签名。
3. **Android 用 debug 证书**：`apksigner verify --print-certs` 输出 `CN=Android Debug`，SHA-256 `7222c1f3cc629bf8c461cbdc89ae38a5f71d3e0d6c2ff6736e7ec58e9361829d`。正式包必须换成维护者持有的密钥，否则不能覆盖升级。
4. **生产 API 未连通**：`https://birdtodo.bird88.cn/healthz` 目前握手失败（域名/证书/服务未就绪），正式包只能到登录页。本轮的登录、同步、离线、提醒实测都跑在测试渠道包（`http://127.0.0.1:4000`）上。

## 待补项

1. Android 真机：安装、启动、页面回归、提醒（锁屏）、返回键、覆盖升级、文件导入导出。
2. 正式 Android 签名密钥接入，重出 APK 并记录新证书指纹。
3. Windows 代码签名证书接入。
4. 生产 API 部署完成后，用正式包做一次登录 + 同步 + 下载回归。
5. 版本冲突面板端到端实测；账号切换后旧数据/旧提醒隔离实测。
6. 系统文件对话框（保存/打开）人工点选确认，导出文件落盘位置核对。
