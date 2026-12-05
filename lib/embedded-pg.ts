import path from 'node:path';
import fs from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';

const rootDir = path.resolve(__dirname, '..');
const dataDir = process.env.PG_DATA_DIR || path.join(rootDir, 'data', 'pg');
const port = Number(process.env.PG_PORT || 5433);
const user = process.env.PG_USER || 'workbench';
const password = process.env.PG_PASSWORD || 'workbench';

let instance: EmbeddedPostgres | null = null;

export function getInstance() {
  if (!instance) {
    fs.mkdirSync(dataDir, { recursive: true });
    instance = new EmbeddedPostgres({
      databaseDir: dataDir,
      user,
      password,
      port,
      persistent: true,
    });
  }
  return instance;
}

export async function startEmbeddedPostgres(database = process.env.PG_DATABASE || 'workbench') {
  const pg = getInstance();
  const initialisedFlag = path.join(dataDir, 'PG_VERSION');
  if (!fs.existsSync(initialisedFlag)) {
    console.log(`[pg] initialising cluster at ${dataDir} on port ${port}`);
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase(database);
    console.log(`[pg] created database ${database}`);
  } catch {
    console.log(`[pg] database ${database} already exists`);
  }
  return pg;
}

export async function stopEmbeddedPostgres() {
  if (!instance) return;
  await instance.stop();
  instance = null;
}
