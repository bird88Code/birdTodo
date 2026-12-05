import fs from 'node:fs';
import path from 'node:path';
import './pg-env';
import { TEST_DB, TEST_EXTERNAL_PG } from './pg-env';
import {
  embeddedDataDir,
  isClusterRunning,
  startEmbeddedPostgres,
  stopEmbeddedPostgres,
} from '../src/db/embedded';

/**
 * 测试集群启动 / 收尾。
 *
 * ## 本机的一个硬事实：大量脏页时 checkpoint 会卡死
 *
 * 一轮 38 个用例会写进大量脏页。此时 PostgreSQL 的 checkpointer 进 checkpoint 后卡在内核 IO 里出不来
 * （`pg_stat_activity` 里它的 `wait_event_type` / `wait_event` 都是空，日志停在
 * `checkpoint starting: time` 之后没有 `checkpoint complete`，十几分钟不动）。由此派生出三种表象：
 *
 *   1. `CHECKPOINT` 语句永远不返回；
 *   2. `pg_ctl stop -m fast` 的 shutdown checkpoint 等不完 → `server does not shut down`；
 *   3. 崩溃恢复结束时的 checkpoint 也卡住 → `redo starts at 0/1572EF0` 之后再也不推进。
 *
 * **边界**：不是任何 checkpoint 都卡。同一台机器上全新的空库 `npm run db:down` 走 fast 停机
 * 1 秒内完成、pid 文件正常清理；开发库也一直走 fast 路径正常。卡的是「一轮测试积累下来的那批脏页」。
 * 测试库没有余量去赌这一点，所以固定用下面这条路径：
 *
 *   - 收尾：`pg_ctl stop -m immediate`（跳过 checkpoint，几秒完成）；
 *   - 启动：数据目录只要初始化过（有 `PG_VERSION`）就视为上一轮遗留，整体 `rename` 到
 *     `data/tmp/pg-test-stale`，重新 initdb（约 80s）。
 *
 * 测试数据本来就每轮由迁移和用例重建，隔离重建换来的是一条 100% 确定的启动路径。
 *
 * ## 超时
 *
 * 900s（`PG_START_TIMEOUT_MS` 可覆盖）只覆盖 initdb + 首次启动，正常 80–120s。
 * 等待期间每 30s 一行心跳。
 */
const START_TIMEOUT_MS = Number(process.env.PG_START_TIMEOUT_MS || 900_000);

/**
 * 上一轮的数据目录能否直接复用。
 *
 * 因为收尾固定走 `-m immediate`（原因见文件头），矩阵常态就是「未正常关闭」：
 * `pg_ctl stop -m immediate` 会把 `postmaster.pid` 删掉，所以「pid 文件残留」这个判据
 * 用不上了。改为看 `PG_VERSION`——只要数据目录已经初始化过，就说明是上一轮留下的，
 * 直接隔离重建。
 */
function needsFreshCluster() {
  return fs.existsSync(path.join(embeddedDataDir(), 'PG_VERSION'));
}

/**
 * 把上一轮的数据目录挪到 `data/tmp/` 下，返回新路径；没有可挪的返回 null。
 *
 * 一律 `renameSync`——同盘 rename 是瞬时的，也不消耗任何删除配额。
 *
 * **默认不删旧目录**（`PG_TEST_CLEAN_STALE=1` 才删）。原因不是洁癖：一份 PG 数据目录
 * 约 4 万个文件，在某些加固环境里（如带「单轮累计删除量」上限的删除守卫）会在几秒内
 * 把配额烧光，连累同一进程后续的 `fs.rmSync`（典型受害者是 vite 构建时清 `dist/web`，
 * 明明只有 2 个文件也会被判成批量删除）。测试跑得好好的，构建却挂了，很难查。
 * 清理交给显式命令 `npm run db:clean-test`，那是一次独立的、可预期的删除。
 */
function quarantineCluster(): string | null {
  if (!needsFreshCluster()) return null;
  const dir = embeddedDataDir();
  const tmpDir = path.join(path.dirname(dir), 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });

  let target = path.join(tmpDir, 'pg-test-stale');
  if (fs.existsSync(target)) {
    if (process.env.PG_TEST_CLEAN_STALE === '1') {
      try {
        fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.log(`[pg] 清理旧隔离目录失败（${message.replace(/\s+/g, ' ').slice(0, 120)}）`);
      }
    }
    if (fs.existsSync(target)) {
      const pad = (n: number) => String(n).padStart(2, '0');
      const now = new Date();
      target = path.join(
        tmpDir,
        `pg-test-stale-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
          `-${pad(now.getHours())}${pad(now.getMinutes())}`
      );
      console.log('[pg] 上一份隔离目录仍在（测试内不删），本次另存一份；用 `npm run db:clean-test` 清理');
    }
  }

  fs.renameSync(dir, target);
  return target;
}

export default async function setup() {
  // 纯前端用例（client/tests）不需要数据库：命令行只筛了 client/tests（npm run test:ui）
  // 或显式 TEST_SKIP_PG=1 时跳过测试集群，其余照常起库。
  const argv = process.argv.join(' ');
  const onlyClientTests = argv.includes('client/tests') && !argv.includes('server/tests');
  if (process.env.TEST_SKIP_PG === '1' || onlyClientTests) {
    console.log('[pg] 本轮只跑前端用例，跳过测试集群');
    return async () => undefined;
  }

  // CI 路径：postgres 由外部提供（GitHub Actions service 容器），这里只跑迁移，
  // 不启动 embedded 实例，收尾也只关闭连接池、不碰库。
  if (TEST_EXTERNAL_PG) {
    const { runMigrations } = await import('../src/db/migrate');
    await runMigrations((msg) => console.log(msg));
    const { sequelize } = await import('../src/db/models');
    return async () => {
      try {
        await sequelize.close();
      } catch {
        // ignore
      }
      console.log('[pg] 外部测试库收尾完成（连接池已关闭）');
    };
  }

  // 测试库不需要 durability，而本机的 fsync 慢到 checkpoint 都跑不完（详见
  // `src/db/embedded.ts` 的 startFlags 注释）。关掉 fsync 后用例与收尾都是秒级。
  process.env.PG_FAST_IO = '1';

  let timer: NodeJS.Timeout | undefined;
  let heartbeat: NodeJS.Timeout | undefined;
  const startedAt = Date.now();

  const quarantined = quarantineCluster();
  if (quarantined) {
    console.log(
      `[pg] 上一轮的集群已挪到 ${quarantined}，本轮重新 initdb（本机 checkpoint 卡死，不做崩溃恢复）`
    );
  }

  heartbeat = setInterval(() => {
    const secs = Math.round((Date.now() - startedAt) / 1000);
    console.log(`[pg] 等待集群就绪… ${secs}s（initdb 或首次启动都在这一步，别中途 kill）`);
  }, 30_000);

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `[pg] 测试集群 ${START_TIMEOUT_MS / 1000}s 内未就绪。确认没有 postgres 进程后把 ${embeddedDataDir()} ` +
            '整个挪走再重跑（测试库无保留数据）。'
        )
      );
    }, START_TIMEOUT_MS);
  });

  try {
    await Promise.race([startEmbeddedPostgres(TEST_DB), timeout]);
  } catch (err) {
    // 超时后 vitest 会直接退出，但 postgres 子进程是独立进程，会留下来当孤儿。
    await stopEmbeddedPostgres().catch(() => undefined);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (heartbeat) clearInterval(heartbeat);
  }

  const { runMigrations } = await import('../src/db/migrate');
  await runMigrations((msg) => console.log(msg));

  const { sequelize } = await import('../src/db/models');

  return async () => {
    // 收尾不追求「干净关闭」。本机的 checkpointer 会卡在内核 IO 里（`wait_event` 为空，
    // 日志停在 `checkpoint starting: time` 没有 `complete`），于是：
    //   - CHECKPOINT 命令卡住
    //   - `pg_ctl stop -m fast` 的 shutdown checkpoint 永远等不完
    //   - 崩溃恢复结束时的 checkpoint 也卡住（所以 `redo starts` 之后不动）
    // 三者同源。既然干净关闭拿不到，就走 `-m immediate`（跳过 checkpoint，几秒完成），
    // 下一轮由 setup 把脏目录隔离重建。轮次耗时因此固定：initdb ~80s + 用例 + 收尾 5s。
    //
    // 踢连接这一步仍然保留：能少杀几个 backend。
    try {
      await sequelize.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity ' +
          'WHERE datname = current_database() AND pid <> pg_backend_pid()'
      );
    } catch {
      // 踢不掉就靠 immediate 的 SIGKILL
    }
    try {
      await sequelize.close();
    } catch {
      // ignore
    }
    await stopEmbeddedPostgres({ preferImmediate: true });
    if (isClusterRunning()) {
      console.log('[pg] 警告：收尾后 postmaster.pid 仍在，下一轮会被隔离重建');
    } else {
      console.log('[pg] 收尾完成（下一轮会隔离重建测试集群）');
    }
  };
}
