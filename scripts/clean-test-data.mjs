#!/usr/bin/env node
/**
 * 清理测试遗留下来的 PostgreSQL 数据目录（`data/tmp/pg-test-stale*`）。
 *
 * 为什么要单独一个命令，而不是在测试收尾里顺手删：
 *
 * 一份 PG 数据目录约 4 万个文件。在某些加固环境里（例如带「单轮累计删除量」上限的
 * 删除守卫），测试进程删一份就会把配额烧光，连累同一进程树后续的 `fs.rmSync`——
 * 典型受害者是 vite 构建时清空 `dist/web/assets`（只有 2 个文件也会被判定为批量删除）。
 * 结果是测试全绿、构建莫名其妙失败，非常难查。
 *
 * 所以测试内只做 rename（瞬时、零配额），删除交给这个显式命令：一次独立的、
 * 使用者自己触发的删除，配额充足。
 *
 * 用法：
 *   npm run db:clean-test          # 删 data/tmp 下的 pg-test-stale*
 *   npm run db:clean-test -- --dry # 只列出，不删
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const tmpDir = path.join(root, 'data', 'tmp');
const dry = process.argv.includes('--dry') || process.argv.includes('--dry-run');

function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // 文件可能正在被回收，忽略
        }
      }
    }
  }
  return total;
}

function human(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}M`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)}K`;
  return `${bytes}B`;
}

if (!fs.existsSync(tmpDir)) {
  console.log('[clean-test] 没有 data/tmp，无需清理');
  process.exit(0);
}

const targets = fs
  .readdirSync(tmpDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('pg-test-stale'))
  .map((entry) => entry.name)
  .sort();

if (targets.length === 0) {
  console.log('[clean-test] 没有遗留的测试数据目录');
  process.exit(0);
}

let freed = 0;
let failed = 0;
for (const name of targets) {
  const full = path.join(tmpDir, name);
  const size = dirSize(full);
  if (dry) {
    console.log(`[clean-test] 将删除 ${name}（${human(size)}）`);
    freed += size;
    continue;
  }
  try {
    fs.rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
    freed += size;
    console.log(`[clean-test] 已删除 ${name}（${human(size)}）`);
  } catch (err) {
    failed += 1;
    const message = err instanceof Error ? err.message : String(err);
    console.log(`[clean-test] 删除失败 ${name}：${message.replace(/\s+/g, ' ').slice(0, 160)}`);
  }
}

if (dry) console.log(`[clean-test] 试运行结束，共 ${targets.length} 份 / ${human(freed)} 可释放`);
else if (failed > 0) {
  console.log(
    `[clean-test] 完成 ${targets.length - failed}/${targets.length}，释放 ${human(freed)}。` +
      '删除失败通常是夹着大文件的操作被系统拦截，或目录仍被 postgres 占用：' +
      '先确认没有 postgres.exe 在跑，再重试一次。'
  );
  process.exit(1);
} else console.log(`[clean-test] 完成，释放 ${human(freed)}`);
