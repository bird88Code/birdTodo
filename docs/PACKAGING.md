# 打包与发布维护说明

面向维护者：这台机器上怎么把网页、Windows 安装包和 Android APK 从同一份前端产物打出来，以及每次发版要检查什么。命令基线来自 `docs/TAURI_RELEASE_PLAN.md` 第四步。

## 1. 一次性工具链

| 依赖 | 用途 | 本机位置（`config/local.toolchain.json`，已 gitignore） |
| --- | --- | --- |
| Node 22 | 构建前端、跑打包脚本 | 系统 PATH |
| Rust 1.90+（含 4 个 Android target） | 编译 Tauri 桌面与 Android | `D:\devTools\rust`（`rustup`/`cargo` 分离目录） |
| MSVC 14.4 + Windows SDK 10.0.26100 | Windows 链接 | `D:\devTools\vsbuildtools` |
| JDK 17 | Gradle 与 apksigner | `D:\devTools\jdk17\jdk-17.0.21.1+2` |
| Android SDK（platform 37 / build-tools 36+）、NDK r27c | Android 编译 | `%LOCALAPPDATA%\Android\Sdk`，NDK junction 到 `D:\devTools\android-sdk\ndk\27.2.12479018` |
| WebView2 运行时 | Windows 安装版运行 | 系统已装 |

`cargo` 需要默认 toolchain 可解析：`C:\Users\<用户>\.rustup` 与 `.cargo` 要指向真实目录（本机用 junction 链到 `D:\devTools\rust\rustup` 和 `D:\devTools\rust\cargo`），否则 `tauri` 调用 cargo 会报 `rustup could not choose a version of cargo`。

Android 首次构建会由 Gradle 自动补装缺失的 SDK Platform / Build-Tools。`src-tauri/gen/android/build.gradle.kts` 里加了阿里云 Maven 镜像（`maven.aliyun.com/repository/google|public`）作为首选源，`dl.google.com` 直连握手不稳定时会失败在 `Could not download ...aar`。

## 2. 渠道

`config/channels.json`：

| 渠道 | API 源 | 标识 | 说明 |
| --- | --- | --- | --- |
| `prod` | `https://birdtodo.bird88.cn` | `cn.bird88.birdtodo` | 正式包，API 必须 HTTPS |
| `test` | 必须显式 `--api-base` | `cn.bird88.birdtodo.test` | 测试包，显示名「玄鸟待办 测试」，可与正式包共存；本机联调指向 `http://127.0.0.1:4000` 时需要 `--allow-insecure` |

渠道同时决定：Tauri `identifier`、`productName`、CSP（`connect-src` 只放行当前 API 源）、`http` 插件的作用域（按渠道生成 `api-scope-<channel>` 能力）。

## 3. 常用命令

```bash
# 一次前端构建 + 三份产物（网页归档 / Windows NSIS / Android APK）
npm run package:all -- --version 1.0.0 --channel prod

# 分步：只准备前端清单，再单独出某一端（复用同一份 dist/web）
npm run package:prepare -- --version 1.0.0 --channel prod
npm run package:web
npm run package:windows
npm run package:android

# 本机联调用的测试包（不会覆盖 release/ 里的正式产物）
$env:BIRDTOO_BUILD_DIR='.build-test'; $env:BIRDTOO_RELEASE_DIR='release/test'
node scripts/package/cli.mjs prepare --version 1.0.0 --channel test --api-base http://127.0.0.1:4000 --allow-insecure
node scripts/package/cli.mjs windows --version 1.0.0 --channel test
```

产物与清单：

```
release/birdTodo-1.0.0-win-x64-setup.exe
release/birdTodo-1.0.0-android-arm64.apk
release/birdTodo-1.0.0-android-certs.txt     # apksigner verify --print-certs 输出
release/birdTodo-1.0.0-web.tar.gz
release/birdTodo-1.0.0-release.json          # 版本、渠道、构建标识、前端摘要、每个产物的 SHA-256
.build/manifest.json                          # 同上的构建期清单
```

`npm run package:all` 只调用一次 `npm run build:web`，三端都消费这一份 `dist/web`，打包前后各校验一次文件清单；清单摘要不一致直接失败（例如中途又改了前端却没重跑 prepare）。

## 4. 安装版运行时的平台差异

| 能力 | Windows | Android |
| --- | --- | --- |
| 会话令牌 | DPAPI（当前用户）加密写到 `%APPDATA%\<identifier>\credentials\` | AndroidKeyStore AES-256-GCM，密文写应用私有目录 |
| 接口请求 | `@tauri-apps/plugin-http`，带 Bearer，15s 连接超时 | 同上 |
| 导出/下载 | 系统保存对话框 → `save_export_file` | 系统文件选择器 / MediaStore 写入「下载」 |
| 提醒 | 应用运行或最小化时 10 秒轮询，弹系统通知 | AlarmManager 精确闹钟 + 通知渠道 `birdtodo_reminders`，点击回主界面并跳转 |
| 离线 | IndexedDB 缓存 + 待同步队列（同一套，三端一致） | 同左 |

网页版仍然用 Cookie 会话、注册 Service Worker；安装版不注册 SW，路由改用 HashRouter（`tauri://localhost` 下没有服务端回退）。

## 5. 签名

- Android：`BIRDTOO_ANDROID_KEYSTORE` / `BIRDTOO_ANDROID_KEYSTORE_PASSWORD` / `_KEY_ALIAS` / `_KEY_PASSWORD` 四个环境变量给正式签名；缺省时 APK 用 debug 签名（`app/build.gradle.kts` 里显式退回），只能开发验证，且无法覆盖升级到正式包。
- Windows：当前无代码签名证书，NSIS 安装包未签名，SmartScreen 会提示；有证书时接 `bundle.windows.certificateThumbprint` 或 `signCommand`。
- 每次发包都保留 `release/*-android-certs.txt`，升级包必须同一张证书。

## 6. CI

`.github/workflows/package.yml`：`workflow_dispatch` 或 `v*` 标签触发，在 `windows-latest` 上装 JDK 17 / Android SDK / NDK，先跑现有检查（typecheck、whitespace、test:api），再 `node scripts/package/cli.mjs all`，上传 `.build/manifest.json` 与三份产物。正式签名凭据走仓库 Secrets。

## 7. 发版检查单

1. `npm run typecheck && npm run lint:whitespace && npm run test:ui && npm run test:api`。
2. `npm run package:all -- --version <新版本> --channel prod`，确认三份产物 `webDigest` 相同。
3. 安装 Windows 包，设置页「版本与构建」里的构建标识与 `release/*.json` 一致。
4. 手机安装 APK，`apksigner verify --print-certs` 指纹与上一版一致才可覆盖升级。
5. 网页用同一份 `-web.tar.gz` 部署（当前 Dockerfile 会重新构建前端，要复用同批产物就挂这份归档）。
6. 发布清单与产物一起归档，附验收报告。
