import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type EmbeddedPostgresType from 'embedded-postgres';
import { Client } from 'pg';
import { ROOT_DIR } from '../lib/paths';

const execFileAsync = promisify(execFile);

const rootDir = ROOT_DIR;
const dataDir = process.env.PG_DATA_DIR || path.join(rootDir, 'data', 'pg');
const port = Number(process.env.PG_PORT || process.env.DB_PORT || 5433);
const user = process.env.PG_USER || process.env.DB_USER || 'workbench';
const password = process.env.PG_PASSWORD || process.env.DB_PASSWORD || 'workbench';

let instance: EmbeddedPostgresType | null = null;

/**
 * 只在真的要用嵌入式数据库时才加载 `embedded-postgres`。
 *
 * 它是 devDependency：生产镜像走 `npm ci --omit=dev`，容器里没有这个包（也不该有，
 * 数据库来自独立容器）。顶层 import 会让 `PG_EMBEDDED=0` 的部署也崩在模块解析上。
 */
async function loadEmbeddedPostgres(): Promise<typeof EmbeddedPostgresType> {
  try {
    const mod = await import('embedded-postgres');
    return ((mod as unknown as { default?: typeof EmbeddedPostgresType }).default ??
      (mod as unknown as typeof EmbeddedPostgresType));
  } catch {
    throw new Error(
      '未安装 embedded-postgres（生产镜像与精简安装不含它）。' +
        '要么设 PG_EMBEDDED=0 并提供外部 PostgreSQL，要么 npm install embedded-postgres。'
    );
  }
}

export function embeddedDataDir() {
  return dataDir;
}

/**
 * 找 `pg_ctl`。`embedded-postgres` 把 PostgreSQL 二进制装在
 * `node_modules/@embedded-postgres/<platform>-<arch>/native/bin/`。
 */
function resolvePgCtl(): string | null {
  const exe = process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl';
  const binDir = process.env.PG_BIN;
  if (binDir) {
    const candidate = path.join(binDir, exe);
    if (fs.existsSync(candidate)) return candidate;
  }
  const platformName =
    process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux';
  const candidate = path.join(
    rootDir,
    'node_modules',
    '@embedded-postgres',
    `${platformName}-${process.arch}`,
    'native',
    'bin',
    exe
  );
  return fs.existsSync(candidate) ? candidate : null;
}

/** 集群现在是否「看起来还开着」——只看 postmaster.pid 在不在。 */
export function isClusterRunning(dir = dataDir) {
  return fs.existsSync(path.join(dir, 'postmaster.pid'));
}

/**
 * 判断上次是不是被强杀的：`postmaster.pid` 还在，但里面记的 PID 已经不存在。
 *
 * PostgreSQL 下一次启动会走崩溃恢复（`syncing data directory (fsync)` + WAL 重放），
 * 在本机实测要几分钟。这条只在启动前打日志用，不替 PG 做决定。
 */
export function isClusterDirty(dir = dataDir) {
  const pidFile = path.join(dir, 'postmaster.pid');
  if (!fs.existsSync(pidFile)) return false;
  const pid = Number(fs.readFileSync(pidFile, 'utf8').split('\n')[0]?.trim());
  if (!Number.isFinite(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return false; // 进程还在，集群大概是正常的（或是另一个集群占了这个 PID）
  } catch {
    return true; // 进程已不存在 → 残留 pid 文件 → 脏
  }
}

/**
 * 测试库的写入策略。
 *
 * 本机磁盘 + 实时扫描下每次 fsync 极慢，实测 `CHECKPOINT` 打一行
 * `checkpoint starting: time` 之后就再没有 `checkpoint complete`（十几分钟不动），
 * 连带 `pg_ctl stop -m fast` 的 shutdown checkpoint 也等不完，退化成 immediate/taskkill，
 * 集群每轮都变脏。
 *
 * 测试库不需要 durability：数据每轮由迁移和用例重建。所以 `PG_FAST_IO=1` 时关掉
 * fsync / full_page_writes / synchronous_commit —— checkpoint 与 shutdown 都变秒级。
 * 代价是进程崩溃可能丢数据或坏库；对测试集群无所谓（脏了直接隔离重建）。
 * **生产与开发库不要开**（`PG_FAST_IO` 只在测试的 global-setup 里设置）。
 */
function startFlags(): string[] {
  if (process.env.PG_FAST_IO !== '1') return [];
  return ['-c', 'fsync=off', '-c', 'full_page_writes=off', '-c', 'synchronous_commit=off'];
}

/** 端口探测：几百毫秒内连得上就认为已有 postgres 实例在跑 */
function portOpen(host: string, port: number, timeoutMs = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

/** 已有实例在跑时补建业务库（等价于 instance.createDatabase，但走普通连接） */
async function ensureDatabaseExists(database: string) {
  const client = new Client({ host: '127.0.0.1', port, user, password, database: 'postgres' });
  try {
    await client.connect();
    await client.query(`CREATE DATABASE "${database.replace(/"/g, '')}"`);
    console.log(`[pg] database ${database} created`);
  } catch {
    // 已存在——常态
  } finally {
    try {
      await client.end();
    } catch {
      // ignore
    }
  }
}

export async function startEmbeddedPostgres(database = process.env.DB_NAME || 'workbench') {
  // 端口上已有 postgres 在跑（典型：`db:up` 常驻、或数据脚本拉起过库之后，
  // 再跑 `npm start` / `npm run dev`）→ 直接复用，不再 spawn。
  // 以前无条件 new + start()，会撞 `postmaster.pid` 锁，应用启动直接崩
  // （2026-12-06 在「迁移后起 dist 产物」时实测撞到，默认 .env 就是 PG_EMBEDDED=1）。
  if (await portOpen('127.0.0.1', port)) {
    console.log(`[pg] 端口 ${port} 已有 postgres 实例在跑，跳过启动直接复用`);
    await ensureDatabaseExists(database);
    return null;
  }
  if (!instance) {
    fs.mkdirSync(dataDir, { recursive: true });
    const EmbeddedPostgres = await loadEmbeddedPostgres();
    const flags = startFlags();
    if (flags.length > 0) console.log('[pg] 已关闭 fsync / full_page_writes / synchronous_commit（测试加速）');
    // 这个版本的 `.d.ts` 没把 `postgresFlags` 列全（运行时支持：`dist/index.js`
    // 启动 postgres 时有 `...this.options.postgresFlags`），所以断言一次。
    const options = {
      databaseDir: dataDir,
      user,
      password,
      port,
      persistent: true,
      postgresFlags: flags,
    } as unknown as ConstructorParameters<typeof EmbeddedPostgresType>[0];
    instance = new EmbeddedPostgres(options);
  }
  const initialised = fs.existsSync(path.join(dataDir, 'PG_VERSION'));
  if (!initialised) {
    console.log(`[pg] initialising cluster at ${dataDir} (port ${port})`);
    await instance.initialise();
  } else if (isClusterDirty()) {
    // 上次没干净关闭。PG 会做全目录 fsync + WAL 重放，几分钟都正常，别以为卡死。
    console.log(
      `[pg] 检测到上次非正常关闭（残留 postmaster.pid）：启动会先 fsync 数据目录再重放 WAL，耗时几分钟属正常`
    );
  }
  await instance.start();
  try {
    await instance.createDatabase(database);
    console.log(`[pg] database ${database} created`);
  } catch {
    // 已存在
  }
  return instance;
}

/**
 * 优雅停机：`pg_ctl stop -m fast`。
 *
 * 为什么不用 `instance.stop()`：`embedded-postgres` 在 Windows 上是用
 * `taskkill /f /t` 强杀 postgres，postmaster 拿不到 shutdown 信号，
 * 只能留下 `postmaster.pid` 走崩溃恢复。测试集群每次收尾都被杀一次，
 * 下一次启动就要花几分钟 fsync —— 这正是「跑一轮测试慢过一轮」的根因。
 *
 * 所以优先 `pg_ctl`（快停：断开客户端、写 shutdown checkpoint、删 pid 文件），
 * 拿不到 pg_ctl 或快停失败才回退到库自带的强制终止，并在日志里说明。
 *
 * 注意：**不依赖本进程里的 `instance`**。`npm run db:down` 是另一个进程，
 * 那里 `instance` 恒为 null；只认 `postmaster.pid`，这样跨进程也能停。
 *
 * 分层降级（每层都好过直接 taskkill）：
 *   1. `pg_ctl stop -m fast`  —— 干净关闭，无崩溃恢复
 *   2. `pg_ctl stop -m immediate` —— 强制断开、跳过 checkpoint；pid 文件会被清掉，
 *      但下次启动仍要做恢复（本机几分钟）
 *   3. 库自带 `stop()` / `taskkill` —— 连 pid 文件都留不下，最脏
 */
export async function stopEmbeddedPostgres(options: { preferImmediate?: boolean } = {}) {
  const pidFile = path.join(dataDir, 'postmaster.pid');

  if (!fs.existsSync(pidFile)) {
    instance = null; // 没在跑（或已经干净停了）
    return;
  }

  const stopWithPgCtl = async (mode: 'fast' | 'immediate', seconds: number) => {
    const pgCtl = resolvePgCtl();
    if (!pgCtl) return 'no-pgctl' as const;
    try {
      await execFileAsync(pgCtl, ['stop', '-m', mode, '-w', '-t', String(seconds), '-D', dataDir], {
        timeout: (seconds + 30) * 1000,
      });
      return fs.existsSync(pidFile) ? ('still-running' as const) : ('stopped' as const);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return `failed: ${message.replace(/\s+/g, ' ').trim()}`;
    }
  };

  // `preferImmediate` 给测试用：本机的 checkpoint 会卡死在内核 IO 里（checkpointer 的
  // wait_event 为空），fast 停机的 shutdown checkpoint 永远等不完。跳过它反而更快。
  if (!options.preferImmediate) {
    const fast = await stopWithPgCtl('fast', 180);
    if (fast === 'stopped') {
      console.log('[pg] 已优雅停止（pg_ctl stop -m fast）');
      instance = null;
      return;
    }
    if (fast === 'no-pgctl') {
      console.log('[pg] 未找到 pg_ctl，回退强制终止；下次启动会做崩溃恢复');
    } else {
      console.log(`[pg] 快停未成功（${fast}），改用 immediate 强制断开`);
    }
  }

  const immediate = await stopWithPgCtl('immediate', 30);
  if (immediate === 'stopped') {
    console.log('[pg] 已停止（pg_ctl stop -m immediate）：pid 文件已清理，下次启动会做崩溃恢复');
    instance = null;
    return;
  }
  if (immediate !== 'no-pgctl') {
    console.log(`[pg] immediate 也未成功（${immediate}），回退强制终止`);
  }

  if (instance) {
    await instance.stop();
    instance = null;
    return;
  }

  // 跨进程（如 `db:down`）：手上没有库的实例，只能按 pid 文件里的 PID 杀。
  const pid = Number(fs.readFileSync(pidFile, 'utf8').split('\n')[0]?.trim());
  if (Number.isFinite(pid) && pid > 0) {
    try {
      await execFileAsync('taskkill', ['/pid', String(pid), '/f', '/t']);
      console.log(`[pg] 已强制终止 PID ${pid}（pid 文件可能残留）`);
    } catch {
      console.log(`[pg] PID ${pid} 已不存在，pid 文件是残留`);
    }
  }
  instance = null;
}
