/**
 * 从 `npm run backup` 的产物恢复到隔离环境，用于验收 AC-33 的恢复演练。
 *
 * 两种模式：
 *   A. 独立实例（生产演练推荐）
 *      npm run restore -- --from data/backups/20261205-1310 --db birdtodo_restore [--force]
 *      需要当前数据库账号有 CREATEDB 权限。
 *   B. 同库独立 schema（无 CREATEDB 权限或本机受限时）
 *      npm run restore -- --from data/backups/20261205-1310 --schema restore_drill [--force]
 *      只新建 schema，所有表建在该 schema 下，不触碰 public 里的现有数据。
 *
 * 共同行为：
 *   1. 执行 server/src/db/migrations/*.sql（与生产同一套迁移）
 *   2. 按 TABLE_ORDER 逐表 `INSERT INTO t SELECT * FROM json_populate_recordset(NULL::t, $1)`
 *   3. 重置每张表的 serial 序列，避免后续插入主键冲突
 *   4. 附件不搬移，恢复后让 DATA_DIR 指向 <备份>/uploads 即可
 *
 * 保护：--db 模式拒绝 birdtodo / workbench / postgres / template1，且不允许等于 .env 的 DB_NAME；
 *       --schema 模式拒绝 public。
 */
import '../server/src/lib/env';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { TABLE_ORDER } from './backup';

const PROTECTED_DB = new Set(['birdtodo', 'workbench', 'postgres', 'template1']);
const PROTECTED_SCHEMA = new Set(['public', 'pg_catalog', 'information_schema']);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const baseConn = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'birdtodo',
  password: process.env.DB_PASSWORD || 'birdtodo',
};

async function restoreInto(client: Client, srcDir: string, meta: any, quote: (s: string) => string, createTarget: () => Promise<void>) {
  await createTarget();

  // 迁移记录表由 migrate.ts 建（不在 .sql 里），恢复时补建，保证备份里的记录能落回去
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`
  );

  const migrationsDir = path.resolve(__dirname, '..', 'server', 'src', 'db', 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await client.query(sql);
    console.log(`[restore] 迁移 ${file}`);
  }

  const tableOrder: string[] = Array.isArray(meta.tableOrder) ? meta.tableOrder : TABLE_ORDER;
  let total = 0;
  for (const table of tableOrder) {
    const file = path.join(srcDir, 'tables', `${table}.json`);
    if (!fs.existsSync(file)) continue;
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(rows) || rows.length === 0) {
      console.log(`[restore] ${table} 空`);
      continue;
    }
    const t = quote(table);
    await client.query(`INSERT INTO ${t} SELECT * FROM json_populate_recordset(NULL::${t}, $1::json)`, [
      JSON.stringify(rows),
    ]);
    await client
      .query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST(COALESCE(MAX(id), 0), 1)) FROM ${t}`)
      .catch(() => undefined);
    total += rows.length;
    console.log(`[restore] ${table} ${rows.length} 行`);
  }
  console.log(`[restore] 完成：${tableOrder.length} 张表 / ${total} 行`);
  return total;
}

async function main() {
  const from = arg('--from');
  const target = arg('--db');
  const schema = arg('--schema');
  const force = process.argv.includes('--force');
  if (!from || (!target && !schema)) {
    console.error('用法：npm run restore -- --from <备份目录> (--db <目标库> | --schema <目标 schema>) [--force]');
    process.exit(2);
  }
  const srcDir = path.resolve(from);
  const metaPath = path.join(srcDir, 'meta.json');
  if (!fs.existsSync(metaPath)) {
    console.error(`[restore] ${metaPath} 不存在，先执行 npm run backup`);
    process.exit(2);
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

  if (target) {
    if (PROTECTED_DB.has(target)) {
      console.error(`[restore] 拒绝恢复进 ${target}，请使用隔离库名（如 birdtodo_restore）`);
      process.exit(2);
    }
    if (target === (process.env.DB_NAME || 'birdtodo')) {
      console.error('[restore] 目标库与当前 .env 的 DB_NAME 相同，拒绝覆盖');
      process.exit(2);
    }

    const admin = new Client({ ...baseConn, database: 'postgres' });
    await admin.connect();
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [target]);
    if (exists.rowCount) {
      if (!force) {
        console.error(`[restore] 目标库 ${target} 已存在；加 --force 重建`);
        await admin.end();
        process.exit(2);
      }
      await admin.query(`DROP DATABASE "${target}" WITH (FORCE)`);
      console.log(`[restore] 已删除旧库 ${target}`);
    }
    await admin.query(`CREATE DATABASE "${target}"`);
    await admin.end();
    console.log(`[restore] 已创建 ${target}`);

    const client = new Client({ ...baseConn, database: target });
    await client.connect();
    await restoreInto(client, srcDir, meta, quote, async () => undefined);
    await client.end();
    console.log(
      `[restore] 用 NODE_ENV=production PORT=4100 DB_NAME=${target} DATA_DIR=${path.join(srcDir, 'uploads')} npm run start 启动核对`
    );
    return;
  }

  if (PROTECTED_SCHEMA.has(schema as string)) {
    console.error(`[restore] 拒绝恢复进 schema ${schema}`);
    process.exit(2);
  }
  const client = new Client({ ...baseConn, database: process.env.DB_NAME || 'birdtodo' });
  await client.connect();
  await restoreInto(client, srcDir, meta, quote, async () => {
    if (force) await client.query(`DROP SCHEMA IF EXISTS ${quote(schema as string)} CASCADE`);
    await client.query(`CREATE SCHEMA ${quote(schema as string)}`);
    await client.query(`SET search_path TO ${quote(schema as string)}`);
    console.log(`[restore] 已创建 schema ${schema}（search_path 仅指向它）`);
  });
  // schema 模式下的验收查询
  const counts = await client.query(
    `SELECT
       (SELECT count(*) FROM ${quote(schema as string)}.tasks) AS tasks,
       (SELECT count(*) FROM ${quote(schema as string)}.projects) AS projects,
       (SELECT count(*) FROM ${quote(schema as string)}.note_revisions) AS revisions,
       (SELECT count(*) FROM ${quote(schema as string)}.inbox_items) AS inbox,
       (SELECT count(*) FROM ${quote(schema as string)}.ai_drafts) AS drafts,
       (SELECT count(*) FROM ${quote(schema as string)}.task_occurrences) AS occurrences,
       (SELECT count(*) FROM ${quote(schema as string)}.resources) AS resources`
  );
  console.log('[restore] 恢复后计数', JSON.stringify(counts.rows[0]));
  console.log('[restore] 抽查（最近一条资料修订）', JSON.stringify((await client.query(
    `SELECT note_uid, revision, source FROM ${quote(schema as string)}.note_revisions ORDER BY id DESC LIMIT 1`
  )).rows[0] || null));
  await client.end();
  console.log('[restore] 逐项对照 meta.json 的 counts，即完成 AC-33 的抽查');
}

main().catch((err) => {
  console.error('[restore] 失败', err);
  process.exit(1);
});
