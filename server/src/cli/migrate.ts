/**
 * 编译后的迁移入口（`node dist/server/src/cli/migrate.js`）。
 *
 * 存在的理由：生产镜像只装 dependencies（`npm ci --omit=dev`），没有 tsx，
 * 而 `npm run db:migrate` 走的是 `tsx scripts/migrate.ts`。容器与精简部署用这个入口。
 * 逻辑与 scripts/migrate.ts 一致，避免两套实现。
 */
import '../lib/env';
import { sequelize } from '../db/models';
import { runMigrations } from '../db/migrate';

const RETRY_MS = 2000;
const MAX_TRIES = 30;

async function waitForDatabase() {
  for (let attempt = 1; attempt <= MAX_TRIES; attempt += 1) {
    try {
      await sequelize.authenticate();
      return;
    } catch (err) {
      if (attempt === MAX_TRIES) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      console.log(`[migrate] 数据库未就绪（第 ${attempt} 次）：${detail}；${RETRY_MS / 1000}s 后重试`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

async function main() {
  await waitForDatabase();
  console.log(`[migrate] ${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}`);
  await runMigrations((msg) => console.log(msg));
  await sequelize.close();
}

main().catch((err) => {
  console.error('[migrate] 失败：', err instanceof Error ? err.message : err);
  process.exit(1);
});
