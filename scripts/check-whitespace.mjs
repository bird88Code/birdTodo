/**
 * 轻量空白检查：找出源码与文档里的行尾空格、制表符与 BOM。
 * 用法：node scripts/check-whitespace.mjs [--fix]
 * 退出码：发现问题时为 1（便于挂到 CI 或提交前检查）。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOTS = ['server/src', 'server/tests', 'client/src', 'scripts', 'docs'];
const EXTRA = ['README.md', 'ACCEPTANCE.md', 'THIRD_PARTY_NOTICES.md'];
const EXTS = new Set(['.ts', '.tsx', '.mjs', '.js', '.sql', '.md', '.json', '.css']);

const problems = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walk(full);
    } else if (EXTS.has(path.extname(entry.name))) {
      check(full);
    }
  }
}

function check(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const lines = raw.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (/[ \t]+$/.test(line)) problems.push(`${file}:${i + 1} 行尾空白`);
    if (line.includes('\t')) problems.push(`${file}:${i + 1} 含制表符`);
    if (i === 0 && line.charCodeAt(0) === 0xfeff) problems.push(`${file}:1 含 BOM`);
  });
}

for (const root of ROOTS) walk(root);
for (const file of EXTRA) if (fs.existsSync(file)) check(file);

if (!problems.length) {
  console.log(`[whitespace] 检查通过（${ROOTS.join(', ')}）`);
  process.exit(0);
}

for (const p of problems) console.log(`[whitespace] ${p}`);
console.log(`[whitespace] 共 ${problems.length} 处`);
process.exit(1);
