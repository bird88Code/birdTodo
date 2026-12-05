/**
 * 整库逻辑备份：不依赖 pg_dump（嵌入式 PostgreSQL 发行版不含客户端工具）。
 *
 * 产物目录 data/backups/<时间戳>/：
 *   meta.json            版本、时间、每张表行数、连接信息（不含密码）
 *   tables/<表>.json     每张表整表 JSON（row_to_json 语义，日期为 ISO 字符串）
 *   uploads/             附件目录副本（DATA_DIR/uploads）
 *
 * 若本机存在 pg_dump（PG_BIN 或 PATH），额外生成 dump/workbench.dump（自定义格式），
 * 便于用 pg_restore 做标准恢复。用法：npm run backup -- --out data/backups
 */
import '../server/src/lib/env';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { sequelize } from '../server/src/db/models';
import { config } from '../server/src/config';

/** 依赖顺序：恢复时按此顺序插入，父表在前。 */
export const TABLE_ORDER = [
  'users',
  'areas',
  'projects',
  'tasks',
  'task_occurrences',
  'inbox_items',
  'origin_links',
  'notes',
  'note_revisions',
  'resources',
  'calendar_events',
  'calendar_events_exceptions',
  'calendar_feeds',
  'push_subscriptions',
  'reminder_deliveries',
  'ai_drafts',
  'change_log',
  'mutation_receipts',
  'import_jobs',
  'export_jobs',
  'schema_migrations',
];

function stamp() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function findPgDump(): string | null {
  const candidates = [
    process.env.PG_BIN ? path.join(process.env.PG_BIN, process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump') : '',
    process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump',
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // 继续尝试下一个
    }
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const baseDir = path.resolve(outIdx >= 0 ? args[outIdx + 1] : path.join(config.backupsDir));
  const dir = path.join(baseDir, stamp());
  fs.mkdirSync(path.join(dir, 'tables'), { recursive: true });

  await sequelize.authenticate();
  const counts: Record<string, number> = {};
  const skipped: string[] = [];

  for (const table of TABLE_ORDER) {
    try {
      const [rows] = await sequelize.query(`SELECT COALESCE(json_agg(t), '[]'::json) AS data FROM "${table}" t`);
      const data = (rows as { data: unknown }[])[0].data;
      const arr = data as unknown[];
      counts[table] = arr.length;
      fs.writeFileSync(path.join(dir, 'tables', `${table}.json`), JSON.stringify(arr, null, 0));
    } catch (err) {
      skipped.push(`${table}: ${(err as Error).message}`);
    }
  }

  const uploadsSrc = config.uploadsDir;
  const uploadsDst = path.join(dir, 'uploads');
  if (fs.existsSync(uploadsSrc)) {
    fs.cpSync(uploadsSrc, uploadsDst, { recursive: true });
  }

  let dumpFile: string | null = null;
  const pgDump = findPgDump();
  if (pgDump) {
    const dumpDir = path.join(dir, 'dump');
    fs.mkdirSync(dumpDir, { recursive: true });
    dumpFile = path.join(dumpDir, 'workbench.dump');
    const env = { ...process.env, PGPASSWORD: config.db.password };
    execFileSync(pgDump, ['-h', config.db.host, '-p', String(config.db.port), '-U', config.db.username, '-Fc', config.db.database], {
      stdio: ['ignore', fs.openSync(dumpFile, 'w'), 'inherit'],
      env,
    });
    console.log(`[backup] pg_dump 完成 ${dumpFile}`);
  }

  const meta = {
    app: 'workbench',
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    db: {
      host: config.db.host,
      port: config.db.port,
      database: config.db.database,
      username: config.db.username,
    },
    tableOrder: TABLE_ORDER,
    counts,
    skipped,
    uploadsCopied: fs.existsSync(uploadsDst),
    pgDumpAvailable: Boolean(pgDump),
    pgDumpFile: dumpFile ? path.relative(dir, dumpFile) : null,
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`[backup] 完成 ${dir}`);
  console.log(`[backup] ${Object.keys(counts).length} 张表 / ${total} 行`);
  if (skipped.length) console.log(`[backup] 跳过 ${skipped.length} 项：${skipped.join('; ')}`);
  console.log(`[backup] 附件目录 ${meta.uploadsCopied ? '已复制' : '不存在'}；pg_dump ${pgDump ? '可用' : '不可用（仅逻辑备份）'}`);
  await sequelize.close();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('[backup] 失败', err);
    process.exit(1);
  });
}
