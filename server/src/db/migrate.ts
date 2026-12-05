import fs from 'node:fs';
import path from 'node:path';
import { sequelize } from './models';
import { config } from '../config';

const migrationsDir = path.join(__dirname, 'migrations');

export async function runMigrations(log: (msg: string) => void = console.log) {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const [appliedRows] = await sequelize.query('SELECT name FROM schema_migrations');
  const applied = new Set((appliedRows as { name: string }[]).map((r) => r.name));

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    log(`[migrate] applying ${file}`);
    await sequelize.transaction(async (tx) => {
      await sequelize.query(sql, { transaction: tx });
      await sequelize.query('INSERT INTO schema_migrations (name) VALUES (:name)', {
        replacements: { name: file },
        transaction: tx,
      });
    });
    count += 1;
  }
  log(`[migrate] ${count} applied, ${files.length - count} already up to date`);
  return { applied: count, total: files.length };
}

export async function dropMigrationsTable() {
  await sequelize.query('DROP TABLE IF EXISTS schema_migrations');
}

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      console.log(`[migrate] connected ${config.db.host}:${config.db.port}/${config.db.database}`);
      await runMigrations();
      await sequelize.close();
    } catch (err) {
      console.error('[migrate] failed', err);
      process.exit(1);
    }
  })();
}
