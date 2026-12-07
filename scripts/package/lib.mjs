/**
 * 多端打包的公共部分：参数解析、渠道配置、一次前端构建 + 清单、Tauri 配置覆盖。
 *
 * 设计原则（对应开发计划第四步）：
 * - 一次 `npm run build:web` 产出 dist/web，三端都消费这一份；
 * - 清单记录每个文件的 SHA-256 与汇总摘要，打包前后各校验一次；
 * - 版本、渠道、API 源、构建标识写进清单，并注入前端与 Rust 二进制。
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');

// 部分宿主（IDE 的沙箱终端）会丢掉 PATHEXT，Tauri 的 Android 环境探测需要它来解析 .bat/.exe
if (process.platform === 'win32' && !process.env.PATHEXT) {
  process.env.PATHEXT = '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC';
}

export const DIST_WEB = path.join(ROOT, 'dist', 'web');
// 构建目录与产物目录可用环境变量重定向，便于在同一台机器上跑测试渠道验证而不覆盖正式产物
export const BUILD_DIR = process.env.BIRDTOO_BUILD_DIR
  ? path.resolve(ROOT, process.env.BIRDTOO_BUILD_DIR)
  : path.join(ROOT, '.build');
export const RELEASE_DIR = process.env.BIRDTOO_RELEASE_DIR
  ? path.resolve(ROOT, process.env.BIRDTOO_RELEASE_DIR)
  : path.join(ROOT, 'release');

/**
 * 本机工具链位置（gitignore，不入库）：把 Rust / JDK / Android SDK 的路径写进
 * config/local.toolchain.json，打包脚本会补齐缺失的环境变量，CI 则直接用 runner 的环境。
 */
const localToolchain = path.join(ROOT, 'config', 'local.toolchain.json');
if (fs.existsSync(localToolchain)) {
  try {
    const { env = {}, pathPrepend = [] } = JSON.parse(fs.readFileSync(localToolchain, 'utf8'));
    // 本机配置优先覆盖：宿主进程可能带着别的 RUSTUP_HOME/JAVA_HOME，会让构建走进空工具链
    for (const [key, value] of Object.entries(env)) {
      if (value) process.env[key] = String(value);
    }
    const extra = pathPrepend.filter(Boolean);
    if (extra.length) process.env.PATH = `${extra.join(path.delimiter)}${path.delimiter}${process.env.PATH}`;
  } catch (err) {
    console.warn(`config/local.toolchain.json 解析失败：${err.message}`);
  }
}

export function parseArgs(argv = process.argv.slice(2)) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) {
      args._.push(item);
      continue;
    }
    const [key, inline] = item.slice(2).split('=');
    if (inline !== undefined) {
      args[key] = inline;
    } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
      args[key] = argv[i + 1];
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

export function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

export function info(message) {
  console.log(`• ${message}`);
}

/**
 * 直接调用本地 Tauri CLI，而不是 `npm run tauri`：
 * npm 在部分宿主里会重置环境变量，导致 cargo 找不到已安装的 toolchain。
 */
export function tauri(args, options = {}) {
  const cli = path.join(ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  if (!fs.existsSync(cli)) fail('缺少 @tauri-apps/cli，请先 npm install');
  const env = {
    ...process.env,
    ...(options.env || {}),
    PATHEXT: process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD',
  };
  return run(process.execPath, [cli, ...args], { ...options, env, shell: false });
}

export function run(command, args, options = {}) {
  const { shell = process.platform === 'win32', ...rest } = options;
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell,
    env: { ...process.env, ...(options.env || {}) },
    ...rest,
  });
  if (result.status !== 0) {
    fail(`${command} ${args.join(' ')} 执行失败（退出码 ${result.status}）`);
  }
  return result;
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

/** dist/web 的逐文件摘要 + 汇总摘要（汇总值就是三端共享的「前端输入摘要」）。 */
export function describeWeb() {
  if (!fs.existsSync(DIST_WEB)) fail('缺少 dist/web，请先执行 prepare');
  const files = walk(DIST_WEB)
    .sort()
    .map((rel) => {
      const full = path.join(DIST_WEB, rel);
      const stat = fs.statSync(full);
      return { path: rel, size: stat.size, sha256: sha256File(full) };
    });
  const digest = createHash('sha256')
    .update(files.map((f) => `${f.sha256}  ${f.path}\n`).join(''))
    .digest('hex');
  return { dir: 'dist/web', fileCount: files.length, digest: `sha256:${digest}`, files };
}

export function verifyWeb(expected) {
  const actual = describeWeb();
  if (actual.digest !== expected.digest) {
    fail(`dist/web 摘要不一致：期望 ${expected.digest}，实际 ${actual.digest}`);
  }
  return actual;
}

export function resolveChannel(args) {
  const channels = readJson(path.join(ROOT, 'config', 'channels.json'));
  // 同名参数允许重复出现（例如 package:all --channel test --api-base X 再传给子步骤），取最后一个
  const scalar = (value) => (Array.isArray(value) ? value[value.length - 1] : value);
  const channel = String(scalar(args.channel) || 'prod');
  const base = channels[channel];
  if (!base) fail(`未知渠道 ${channel}，可选：${Object.keys(channels).join(' / ')}`);

  const apiBase = String(scalar(args['api-base']) || base.apiBase || '').replace(/\/+$/, '');
  if (!apiBase) fail(`渠道 ${channel} 没有配置 API 地址：${base.apiBaseHint || '请用 --api-base 指定'}`);
  let parsed;
  try {
    parsed = new URL(apiBase);
  } catch {
    fail(`API 地址不是合法 URL：${apiBase}`);
  }
  const insecureAllowed = (Boolean(scalar(args['allow-insecure'])) || Boolean(args.allowInsecure)) && channel !== 'prod';
  if (parsed.protocol !== 'https:' && !(insecureAllowed && parsed.protocol === 'http:')) {
    fail(`API 地址必须是 HTTPS：${apiBase}`);
  }
  if (!parsed.hostname) fail('API 地址缺少主机名');
  return { ...base, channel, apiBase, apiBaseHost: parsed.host };
}

export function resolveVersion(args) {
  const pkgFile = path.join(ROOT, 'package.json');
  const pkg = readJson(pkgFile);
  const version = String(args.version || pkg.version || '');
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    fail(`版本号不合法：${version}（示例 1.0.0）`);
  }
  if (version !== pkg.version) {
    // 单一版本源：package.json；Tauri 的 version 指向它
    run('npm', ['version', version, '--no-git-tag-version', '--allow-same-version']);
  }
  return version;
}

export function buildId(commit) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const short = (commit || 'nogit').slice(0, 7);
  return `${short}-${stamp}`;
}

export function cspFor(apiBase) {
  const host = new URL(apiBase).host;
  const wsHosts = apiBase.startsWith('https:') ? `wss://${host}` : `ws://${host}`;
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ipc: http://ipc.localhost ${apiBase} ${wsHosts}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * 生成 Tauri 的配置覆盖（--config 合并到 tauri.conf.json）。
 * productName / identifier / CSP / 安装方式按渠道区分，测试包不会覆盖正式包。
 */
export function writeTauriOverlay(target, { version, channel, apiBase, identifier, productName }) {
  const overlay = {
    productName,
    identifier,
    version,
    app: {
      security: {
        csp: cspFor(apiBase),
        // 渠道的 API 主机随构建变化，能力文件里的固定域名无法覆盖测试渠道，这里按当前渠道追加一条
        capabilities: [
          {
            identifier: `api-scope-${channel}`,
            description: '允许安装版访问当前渠道的 API 主机',
            windows: ['main'],
            permissions: [
              { identifier: 'http:default', allow: [{ url: `${apiBase}/*` }] },
            ],
          },
        ],
      },
    },
  };
  if (target === 'windows') {
    overlay.bundle = {
      targets: ['nsis'],
      windows: {
        nsis: {
          installMode: 'currentUser',
          languages: ['SimpChinese'],
          displayLanguageSelector: false,
          installerIcon: 'icons/icon.ico',
        },
      },
    };
  }
  if (target === 'android') {
    // apk 由 CLI 的 --apk 决定，这里只固定最低系统版本
    overlay.bundle = { android: { minSdkVersion: 24 } };
  }
  const file = path.join(BUILD_DIR, `tauri.${target}.json`);
  writeJson(file, overlay);
  return file;
}

/** 一次前端构建 + 清单落盘。 */
export function prepare(args = {}) {
  const version = resolveVersion(args);
  const channel = resolveChannel(args);
  const commit = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain']).length > 0;
  const id = buildId(commit);

  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(RELEASE_DIR, { recursive: true });

  const env = {
    VITE_BIRDTOO_API_BASE: channel.apiBase,
    VITE_BIRDTOO_CHANNEL: channel.channel,
    VITE_BIRDTOO_BUILD_ID: id,
    BIRDTOO_API_BASE: channel.apiBase,
    BIRDTOO_BUILD_ID: id,
  };

  info(`版本 ${version} · 渠道 ${channel.channel} · API ${channel.apiBase}`);
  if (!args['skip-build']) {
    info('一次前端构建：npm run build:web');
    run('npm', ['run', 'build:web'], { env });
  }

  const web = describeWeb();
  const manifest = {
    product: 'birdTodo',
    version,
    channel: channel.channel,
    apiBase: channel.apiBase,
    // 测试渠道可能指向隔离的 http 环境，允许策略随清单落到后续 windows/android 步骤
    allowInsecure: channel.apiBase.startsWith('http://'),
    identifier: channel.identifier,
    buildId: id,
    commit: commit || null,
    dirty,
    generatedAt: new Date().toISOString(),
    env,
    web,
  };
  writeJson(path.join(BUILD_DIR, 'manifest.json'), manifest);
  info(`前端清单：${web.fileCount} 个文件，摘要 ${web.digest}`);
  return manifest;
}

export function loadManifest() {
  const file = path.join(BUILD_DIR, 'manifest.json');
  if (!fs.existsSync(file)) fail('缺少 .build/manifest.json，请先执行 npm run package:prepare');
  return readJson(file);
}

export function recordArtifact(manifest, entry) {
  const file = path.join(BUILD_DIR, 'manifest.json');
  const current = readJson(file);
  current.artifacts = current.artifacts || [];
  current.artifacts = current.artifacts.filter((item) => item.name !== entry.name);
  current.artifacts.push(entry);
  writeJson(file, current);

  const releaseManifest = path.join(RELEASE_DIR, `birdTodo-${manifest.version}-release.json`);
  writeJson(releaseManifest, current);
  return releaseManifest;
}

export function copyArtifact(source, name) {
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const target = path.join(RELEASE_DIR, name);
  fs.copyFileSync(source, target);
  return target;
}

export function artifactEntry(file, manifest) {
  return {
    name: path.basename(file),
    path: path.relative(ROOT, file).split(path.sep).join('/'),
    size: fs.statSync(file).size,
    sha256: sha256File(file),
    webDigest: manifest.web.digest,
    version: manifest.version,
    channel: manifest.channel,
    buildId: manifest.buildId,
  };
}
