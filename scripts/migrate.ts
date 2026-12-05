import '../server/src/lib/env';
import { sequelize } from '../server/src/db/models';
import { runMigrations } from '../server/src/db/migrate';
import { ensureDatabase } from './lib/ensure-db';

(async () => {
  try {
    await ensureDatabase();
    await sequelize.authenticate();
    console.log(`[migrate] ${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}`);
    await runMigrations();
    await sequelize.close();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
