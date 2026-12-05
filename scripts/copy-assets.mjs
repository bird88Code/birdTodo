/**
 * 构建后处理：把 `.sql` 迁移文件复制进 `dist`。
 *
 * tsc 只编译 .ts，而 `server/src/db/migrate.ts` 运行时按 `__dirname/migrations` 读 .sql。
 * 不复制的话，`npm start` / 容器里的 `db:migrate:dist` 都会报 ENOENT。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const from = path.join(root, 'server', 'src', 'db', 'migrations');
const to = path.join(root, 'dist', 'server', 'src', 'db', 'migrations');

if (!fs.existsSync(from)) {
  console.error(`[copy-assets] 源目录不存在：${from}`);
  process.exit(1);
}

fs.mkdirSync(to, { recursive: true });
const files = fs.readdirSync(from).filter((name) => name.endsWith('.sql'));
for (const name of files) {
  fs.copyFileSync(path.join(from, name), path.join(to, name));
}
console.log(`[copy-assets] 迁移文件 ${files.length} 个 → ${path.relative(root, to)}`);
