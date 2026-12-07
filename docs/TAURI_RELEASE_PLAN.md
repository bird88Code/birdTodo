# 玄鸟待办 Windows 与 Android 开发计划

## 交付目标

在 `D:\codex\coding\birdTodo\app` 的现有项目中接入 **Tauri 2**。首版交付 Windows x64 NSIS 安装程序 `.exe` 和 Android arm64 正式签名 `.apk`，同时产出可部署的网页版归档。三个端使用同一套 React 页面、待办逻辑、API 和服务端数据。两份安装包内嵌同一次 Vite 构建的静态文件，安装后直接打开自身界面。

本期完成安装、登录、任务与项目等现有页面、三端同步、离线续作、文件导入导出、已同步提醒的系统通知和覆盖升级。当前任务交付范围截至构建产物与验收报告。微信小程序、应用商店上架和自动更新留到后续。正式 API 地址暂按 `https://birdtodo.bird88.cn` 规划，发布构建前由维护者确认实际地址和证书。

## 一、开发前确认基线

| 位置 | 现状及开发关注点 |
| --- | --- |
| `package.json`、`client/vite.config.ts` | Node.js 22，`npm run build:web` 产出 `dist/web`。Vite 会给 Service Worker 写入构建标记。 |
| `client/src/main.tsx`、`client/src/components/Shell` | 网页用 `BrowserRouter`。桌面侧栏和手机底栏已按视口切换，继续复用。 |
| `client/src/lib/api.ts`、`server/src/lib/auth.ts`、`server/src/routes/index.ts` | 网页按同域拼 API 并携带 Cookie。登录和注册响应已有会话令牌，服务端支持 `Authorization: Bearer`。 |
| `client/src/lib/app-context.tsx`、`client/src/lib/offline.ts`、`client/public/sw.js` | IndexedDB 保存按账号区分的队列和冲突。网页读取缓存由 Service Worker 提供，启动时的 `/auth/me` 失败会清掉页面登录态。 |
| `client/src/pages/settings.tsx`、`server/src/routes/index.ts` | 设置页有直接拼接的日历和备份下载链接，以及用当前页面来源生成的 MCP 地址。还有需要身份认证的资源文件接口。 |
| `.github/workflows/ci.yml`、`scripts/ui-check.mjs`、`ACCEPTANCE.md` | 已有类型检查、单测、真实数据库 API 测试及浏览器冒烟测试。安装版需要另补实机证据。 |

开始前记录分支、提交和 `git status --short`，保留现有未提交改动。用隔离数据库与专用测试账号做开发及验收。先跑现有类型检查、前端测试、API 测试和主要浏览器流程，记录实际通过的用例数及环境问题，作为改造前基线。

## 二、代码结构和运行方式

- **保留一套业务页面。** `client/src/pages`、`components` 和共享业务模块继续服务网页、Windows、Android。新增平台代码集中在 `client/src/lib/platform/` 与 `src-tauri/`，分别处理运行方式、传输、会话、文件、通知和系统导航。页面调用公共接口，例如导出走同一个下载操作。
- **一个 Tauri 工程。** 在 `app` 安装并锁定 Tauri 2 CLI、JS API 和实际使用的插件。共享 Rust 入口，提交 `Cargo.lock` 和可复现构建所需的 Android 工程及 Gradle Wrapper。`src-tauri/tauri.conf.json` 的 `frontendDist` 指向 `../dist/web`。使用现有应用标识素材生成 Windows 和 Android 所需图标，显示名用「玄鸟待办」。
- **同一份前端选择运行模式。** 用 Tauri 的运行时检测区分安装版与网页。网页沿用 `BrowserRouter` 和同域 API，安装版使用同一套路由表并采用 `HashRouter`，兼顾安装包内的刷新和深链接。清查硬编码内部链接，将跳转统一交给路由，测试任务、项目及日历带参数的直达链接。Service Worker 和 Web Push 只在网页启用。
- **稳定应用身份。** 首个正式包之前确认 Tauri identifier、Android applicationId 和 Windows 安装身份。APK 正式更新沿用同一签名主体，`versionCode` 递增。各端版本取自同一个发布版本源。固定生产 WebView 来源与应用数据目录，避免升级时丢失 IndexedDB、登录和待同步操作。测试包用可区分的标识和配置，避免覆盖正式包。 [Tauri 资源配置](https://v2.tauri.app/reference/config/#frontenddist) · [Tauri WebView 来源配置](https://v2.tauri.app/reference/config/#usehttpsscheme) · [Android 覆盖安装规则](https://developer.android.com/google/play/app-updates)

## 三、开发任务与完成条件

### 第一步　先验证两个安装壳

- Windows 准备 Microsoft C++ Build Tools、MSVC Rust 和 WebView2。Android 准备 Android Studio、兼容的 JDK、SDK、NDK 和 Rust Android 目标。记录实际可复现的工具链版本，Windows 构建机可同时承担两种打包任务。
- 用现有 React 构建静态资源，先分别做出可安装的 Windows 测试包和 Android 测试 APK。检查两端从系统入口启动、应用名和图标正确、关闭并重新打开后仍可渲染。
- Windows 沿用系统标题栏，验证缩放、窄窗口、最小化、最大化与还原。Android 验证状态栏及底部安全区、软键盘不盖住主要操作、系统返回键、横竖屏切换及前后台恢复。两端继续使用现有响应式布局。 [Tauri 构建环境](https://v2.tauri.app/start/prerequisites/)

### 第二步　统一 API、会话和文件入口

- 网页保留同域请求和 Cookie。安装版从一个明确的渠道配置读取 HTTPS 服务地址，公共 API 入口将请求交给受限的 Tauri 原生网络层，复用现有登录响应和 Bearer 认证。将可请求的来源限制为配置的 API 主机，保留 JSON、`FormData`、查询参数、401、409 和网络失败等现有语义。在两端的成品里验证真实请求，尤其是带鉴权的上传和下载。
- 安装版令牌存系统保护的凭据存储，例如 Windows 用户级加密存储和 Android Keystore 保护的应用私有存储。避免把令牌写入网页存储、URL、诊断日志或构建产物。退出、账号切换和明确的 401 要撤掉旧会话，网络暂不可达要进入离线状态。敏感请求与文件下载绑定已配置的 API 源，跨源跳转不得携带会话。仅开放实际使用的 Tauri 权限，外链放到系统浏览器。
- 用测试和正式两套地址验证 `/healthz`、登录及至少一个受保护的 API。开发配置可用隔离的 HTTPS 环境，正式包缺少有效 HTTPS 地址时构建报错。生产安装包配置来源可审计且与产物记录一致。连接失败时区分网络错误、证书错误和凭据过期。
- 从相同的 API 配置派生复制给 AI 使用的 MCP 地址。日历 ICS、CSV、备份 ZIP 和资源下载统一走有身份认证的文件流程。Windows 用系统保存对话框，Android 用系统文件选择或保存能力并处理 `content://` URI。验证导入或上传的二进制内容、文件名和取消操作，处理无权限、空间不足和服务器错误。 [Tauri 权限](https://v2.tauri.app/security/capabilities/) · [Android 系统文件访问](https://developer.android.com/training/data-storage/shared/documents-files)

### 第三步　补齐离线续作和提醒

- 复用现有 IndexedDB 离线队列以及 `mutationId` 和 `baseRevision`。联网、应用回到前台和用户手动同步均走现有补传逻辑。断网或中断时保留队列，超时重试不产生第二条任务，版本冲突继续进入同步面板。
- 安装版给必要的已访问列表与详情提供按「API 环境＋账号」隔离的本地缓存。使用最近一次在线确认的用户身份进入离线模式，只展示该身份曾缓存的内容。首次安装离线时展示明确的联网登录提示。账号切换、凭据失效时隔离旧缓存，保留待同步队列给对应账号重登后处理。支持断网时完全关闭再启动，不能以空数据或强制跳回登录页代替验收。
- 继续用现有服务端提醒记录，并以 `GET /reminders?filter=upcoming` 为候选来源，检查其分页上限、同一事项的多订阅投递和取消规则。客户端按事项、时间与发生实例去重，在同步后更新或撤销本机计划。网页沿用 Web Push，安装版用系统通知并通过现有路由打开任务或日程。
- **首版通知边界**覆盖 Windows 应用运行或最小化、Android 正常进入后台和锁屏后投递已同步的提醒。Android 使用系统调度能力，验证通知权限、计划变更和系统限制下的行为，拒绝权限时应用内仍可查看提醒。关停 Windows 进程和安卓强行停止应用的提醒、本机离线期间其他端改期的即时推送，均属于后续能力。重新同步后取消或更新本地计划。 [Tauri 通知](https://v2.tauri.app/plugin/notification/) · [Android 提醒调度](https://developer.android.com/develop/background-work/services/alarms)

### 第四步　接入一次构建、多端打包

流水线从同一提交、锁文件和发布配置开始。先运行现有检查，再执行一次 `npm run build:web`。为 `dist/web` 生成文件清单和 SHA-256，记录 Git 提交、产品版本、渠道、API 来源及构建标识。网页归档、Windows 和 Android 任务都消费该产物。打包前后校验清单，输入丢失或摘要不一致时直接失败。安装版显示可核对的版本和构建标识。

| 入口或产物 | 需要落地的行为 |
| --- | --- |
| `npm run package:all` | 接收版本和环境，顺序执行准备、网页归档、Windows 与 Android 打包。本地与 CI 共用构建脚本。 |
| `npm run package:windows` | 复用已准备的 `dist/web`，走 Tauri Windows NSIS 构建。命令基线为 `npm run tauri -- build --target x86_64-pc-windows-msvc --bundles nsis`。 |
| `npm run package:android` | 复用同一份 `dist/web`，走 Tauri Android 构建。命令基线为 `npm run tauri -- android build --target aarch64 --apk`，用可持续升级的正式证书签名。 |
| 网页归档 | 归档本次的 `dist/web`，保持服务器可用的目录结构。当前 Dockerfile 会重新构建前端，直接运行现有 Docker 构建会得到另一次前端构建。部署若采用本次同批产物，应加载这份归档。 |
| GitHub Actions | 新增独立打包流程，先产出并上传共享网页文件，再由两个打包任务下载校验，或者在一台配齐工具链的 Windows runner 上顺序消费。现有 CI 继续检查网页和 API。 |

上表的 `package:*` 是本次要新增的命令。建议统一入口为 `npm run package:all -- --version <版本> --channel <渠道>`，渠道配置统一给出 API 地址与安装身份，签名凭据走安全配置。Tauri 的生产构建钩子只校验已构建资源，避免两个产物分别触发 Vite。每个包单独计算 SHA-256，发布清单同时记录共同的前端摘要。若改了服务器 API，先在测试环境跑旧网页或上一版安装包的兼容回归，再进入打包。 [Tauri CLI](https://v2.tauri.app/reference/cli/) · [Windows 打包](https://v2.tauri.app/distribute/windows-installer/) · [Android 签名](https://v2.tauri.app/distribute/sign/android/)

正式签名密钥由维护者持有，通过本机安全配置或 CI Secrets 注入。Android 用 `apksigner verify --print-certs` 留存公开证书指纹和验证结果。缺少正式签名时可提交测试 APK 完成开发验证，并单列正式 APK 待补项。Windows 有证书时签名并验证，缺少证书时在交付记录里注明实际签名状态及安装实测结果。

## 四、验收清单

| 编号 | 操作 | 通过标准 |
| --- | --- | --- |
| BT-01 一次构建 | 从同一提交运行完整打包流程，检查三份产物 | 只调用一次生产前端构建。三份产物的发布清单记录相同前端摘要与版本。安装版显示的构建标识一致。 |
| BT-02 安装启动 | 在 Windows x64 和 Android arm64 分别全新安装成品 | 从开始菜单及手机桌面打开。应用名、图标、窗口、返回键和键盘行为正常。记录实际系统版本和 WebView 版本。 |
| BT-03 页面回归 | 浏览今天、全部待办、日历、灵感、项目和设置，进入任务和资料详情并返回 | 三端能完成主要读写。测试路由刷新、直达链接、窄屏和宽屏。现有 PWA 能注册 Service Worker 和打开原网页路由。 |
| BT-04 三端同步 | 网页登录新建待办 → Windows 改期 → 安卓完成 → 网页刷新 | 三端读取同一 UID 和最终状态。日历、项目或今天页的派生视图一致。 |
| BT-05 断网续作 | 安卓登录并加载数据 → 断网 → 编辑任务 → 完全关闭再启动 → 恢复网络 | 可查看已缓存数据和待同步操作。联网后操作只提交一次。用第二个客户端制造版本冲突，保留两份数据且能处理冲突。Windows 重复主流程。 |
| BT-06 会话隔离 | 关闭重开、离线、模拟失效、退出、切换账号、重登 | 重开能恢复有效会话。断网与 401 的表现可区分。旧账号数据和提醒不出现在新账号，原账号重登能继续处理自己的队列。 |
| BT-07 文件 | 导入测试 ICS，上传小文件并下载，再导出 CSV、ICS 与完整备份 ZIP | Windows 和安卓可选取、保存、打开文件。下载内容和扩展名正确，取消选择与错误有明确反馈。 |
| BT-08 提醒 | 创建带提醒的任务，分别在 Windows 最小化和安卓锁屏等待，再测试改期、关闭权限和通知点击 | 已同步提醒在列明的系统条件下按计划出现，记录实际时间及延迟。旧计划取消，点击定位到目标。权限关闭时保留应用内提醒。 |
| BT-09 覆盖升级 | 安装早一版留下一条离线操作和登录态，用同身份更高版本覆盖 | Android 签名和包名可升级，Windows 同应用可覆盖安装。再次启动保持设置与离线队列，联网能补传。 |
| BT-10 网页和服务端兼容 | 运行原有类型检查、空白检查、前端单测、API 测试、网页 UI 冒烟 | 记录通过用例和实际产物路径，网页登录、同步、下载、PWA 入口无回归。 |

模拟器用于开发和补测，Android 真机记录单列。未持有真机时，报告须注明哪些条目只有模拟器证据。接口连通与登录使用隔离账号，正式环境验证只在维护者提供目标环境后进行。

## 五、交付清单

1. Tauri 和 Android 构建工程、共享平台适配、构建脚本及 CI 改动。更新 README 或现有部署文档里对应的本地命令。
2. `birdTodo-<version>-win-x64-setup.exe`、`birdTodo-<version>-android-arm64.apk`、`birdTodo-<version>-web.tar.gz`，以及每份文件的 SHA-256 和前端输入摘要。成品按统一命名归档。
3. 一份验收报告，列出提交号、版本、构建日志、工具链、设备环境、安装及同步证据、APK 公开证书指纹、Windows 签名状态，以及仍需验证的具体项目。
4. 一段维护说明，写清后续只在共享代码里改业务，发版入口从同一提交生成全部产物。后端发布与客户端发版分开管理，服务端 API 保持对仍在使用的旧客户端兼容。
