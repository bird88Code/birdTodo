#!/usr/bin/env node
/**
 * 打包入口：
 *   node scripts/package/cli.mjs prepare  --version 1.0.0 --channel prod
 *   node scripts/package/cli.mjs web
 *   node scripts/package/cli.mjs windows
 *   node scripts/package/cli.mjs android
 *   node scripts/package/cli.mjs all      --version 1.0.0 --channel prod
 *
 * `all` 只构建一次前端，网页归档 / Windows / Android 都消费同一份 dist/web，
 * 并且每个产物打包前后都校验同一份清单。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  artifactEntry,
  BUILD_DIR,
  copyArtifact,
  fail,
  info,
  loadManifest,
  parseArgs,
  prepare,
  RELEASE_DIR,
  recordArtifact,
  resolveChannel,
  resolveVersion,
  ROOT,
  run,
  sha256File,
  tauri,
  verifyWeb,
  writeTauriOverlay,
} from './lib.mjs';

function newest(files) {
  return files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

function findFile(dir, predicate) {
  if (!fs.existsSync(dir)) return null;
  const stack = [dir];
  const hits = [];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (predicate(full)) hits.push(full);
    }
  }
  return hits.length ? newest(hits) : null;
}

function buildWebArchive(manifest) {
  verifyWeb(manifest.web);
  const name = `birdTodo-${manifest.version}-web.tar.gz`;
  const target = path.join(RELEASE_DIR, name);
  info(`网页归档：${name}`);
  run('tar', ['-czf', target, '-C', path.join(ROOT, 'dist', 'web'), '.']);
  verifyWeb(manifest.web);
  return target;
}

function buildWindows(manifest, args) {
  const channel = resolveChannel({
    ...args,
    channel: manifest.channel,
    'api-base': manifest.apiBase,
    allowInsecure: manifest.allowInsecure,
  });
  const overlay = writeTauriOverlay('windows', {
    version: manifest.version,
    channel: manifest.channel,
    apiBase: manifest.apiBase,
    identifier: channel.identifier,
    productName: channel.productName,
  });
  verifyWeb(manifest.web);
  info('Tauri Windows 构建（NSIS，复用已构建的 dist/web）');
  tauri([
    'build',
    '--target',
    'x86_64-pc-windows-msvc',
    '--bundles',
    'nsis',
    '--config',
    overlay,
  ], { env: manifest.env });
  verifyWeb(manifest.web);

  const bundleDir = path.join(ROOT, 'src-tauri', 'target', 'x86_64-pc-windows-msvc', 'release', 'bundle', 'nsis');
  const exe = findFile(bundleDir, (file) => file.toLowerCase().endsWith('.exe'));
  if (!exe) fail(`没有找到 NSIS 安装包：${bundleDir}`);
  const target = copyArtifact(exe, `birdTodo-${manifest.version}-win-x64-setup.exe`);
  info(`Windows 安装包：${path.relative(ROOT, target)}`);
  return target;
}

function buildAndroid(manifest, args) {
  const channel = resolveChannel({
    ...args,
    channel: manifest.channel,
    'api-base': manifest.apiBase,
    allowInsecure: manifest.allowInsecure,
  });
  const overlay = writeTauriOverlay('android', {
    version: manifest.version,
    channel: manifest.channel,
    apiBase: manifest.apiBase,
    identifier: channel.identifier,
    productName: channel.productName,
  });

  const androidProject = path.join(ROOT, 'src-tauri', 'gen', 'android');
  if (!fs.existsSync(androidProject)) {
    fail('缺少 src-tauri/gen/android：请先执行 npm run tauri -- android init（需配置 ANDROID_HOME / NDK_HOME / JAVA_HOME）');
  }

  verifyWeb(manifest.web);
  info('Tauri Android 构建（arm64 APK，复用已构建的 dist/web）');
  tauri([
    'android',
    'build',
    '--target',
    'aarch64',
    '--apk',
    '--config',
    overlay,
  ], {
    env: {
      ...manifest.env,
      BIRDTOO_APP_ID_SUFFIX: channel.appIdSuffix || '',
    },
  });
  verifyWeb(manifest.web);

  const apkDir = path.join(androidProject, 'app', 'build', 'outputs', 'apk');
  const apk = findFile(apkDir, (file) => file.endsWith('release.apk') || file.endsWith('-release-unsigned.apk'));
  if (!apk) fail(`没有找到 APK：${apkDir}`);
  const target = copyArtifact(apk, `birdTodo-${manifest.version}-android-arm64.apk`);
  info(`Android 安装包：${path.relative(ROOT, target)}`);

  // 记录签名主体与校验结果，便于后续升级沿用同一签名
  const buildTools = path.join(process.env.ANDROID_HOME || '', 'build-tools');
  let apksignerJar = null;
  if (fs.existsSync(buildTools)) {
    for (const version of fs.readdirSync(buildTools).sort().reverse()) {
      const candidate = path.join(buildTools, version, 'lib', 'apksigner.jar');
      if (fs.existsSync(candidate)) {
        apksignerJar = candidate;
        break;
      }
    }
  }
  if (apksignerJar) {
    try {
      // 直接用 java 调 apksigner.jar：跨平台，且不依赖 .bat 的 cmd 转义
      const result = execFileSync(
        process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java.exe') : 'java',
        ['-jar', apksignerJar, 'verify', '--print-certs', target],
        { encoding: 'utf8' },
      );
      fs.writeFileSync(path.join(RELEASE_DIR, `birdTodo-${manifest.version}-android-certs.txt`), result);
      info('Android 签名证书指纹已写入 release/*-android-certs.txt');
    } catch (err) {
      info(`apksigner 校验失败（可能是未签名包）：${err.message}`);
    }
  }
  return target;
}

function finish(manifest, files) {
  let releaseManifest = null;
  for (const file of files) {
    releaseManifest = recordArtifact(manifest, artifactEntry(file, manifest));
  }
  if (releaseManifest) {
    info(`发布清单：${path.relative(ROOT, releaseManifest)}`);
    const current = JSON.parse(fs.readFileSync(releaseManifest, 'utf8'));
    for (const item of current.artifacts) {
      console.log(`  ${item.name}  sha256=${item.sha256}`);
    }
  }
}

const args = parseArgs();
const command = args._[0] || 'all';

if (command === 'prepare') {
  prepare(args);
} else if (command === 'web') {
  const manifest = loadManifest();
  finish(manifest, [buildWebArchive(manifest)]);
} else if (command === 'windows') {
  const manifest = loadManifest();
  finish(manifest, [buildWindows(manifest, args)]);
} else if (command === 'android') {
  const manifest = loadManifest();
  finish(manifest, [buildAndroid(manifest, args)]);
} else if (command === 'all') {
  const manifest = prepare(args);
  const files = [];
  if (!args['skip-web']) files.push(buildWebArchive(manifest));
  if (!args['skip-windows']) files.push(buildWindows(manifest, args));
  if (!args['skip-android']) files.push(buildAndroid(manifest, args));
  finish(manifest, files);
} else {
  fail(`未知命令 ${command}`);
}
