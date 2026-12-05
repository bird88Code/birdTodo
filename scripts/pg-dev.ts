import { startEmbeddedPostgres, stopEmbeddedPostgres } from '../server/src/db/embedded';

const action = process.argv[2] || 'start';

(async () => {
  if (action === 'start') {
    const pg = await startEmbeddedPostgres();
    // eslint-disable-next-line no-console
    console.log(`[pg] running on 127.0.0.1:${process.env.PG_PORT || 5433} (Ctrl+C to stop)`);
    const shutdown = async () => {
      await stopEmbeddedPostgres();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    void pg;
  } else {
    await stopEmbeddedPostgres();
    console.log('[pg] stopped');
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
