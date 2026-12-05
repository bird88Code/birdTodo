import { sequelize } from '../server/src/db/models';
import { seedDemo } from './seed';
import { ensureDatabase } from './lib/ensure-db';

/**
 * 清空演示数据并重新播种。只用于本地开发与验收，不用于生产。
 * 生产数据的迁移与恢复见 docs/DEPLOY.md。
 */
const TABLES = [
  'reminder_deliveries',
  'task_occurrences',
  'origin_links',
  'change_log',
  'mutation_receipts',
  'ai_drafts',
  'note_revisions',
  'notes',
  'resources',
  'tasks',
  'calendar_events_exceptions',
  'calendar_events',
  'calendar_feeds',
  'import_jobs',
  'export_jobs',
  'inbox_items',
  'push_subscriptions',
  'projects',
  'areas',
  'users',
];

async function main() {
  await ensureDatabase();
  await sequelize.authenticate();
  await sequelize.query(`TRUNCATE TABLE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
  console.log('[reset] 已清空', TABLES.length, '张表');
  const result = await seedDemo(process.env.SEED_EMAIL || undefined, process.env.SEED_PASSWORD || undefined);
  console.log('[reset] 演示账号', result.created ? '已重建' : '已存在');
  await sequelize.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
