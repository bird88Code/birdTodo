import { config } from './config';
import { sequelize } from './db/models';
import { createApp } from './app';
import { deliverDueReminders, initPush } from './services/reminders';
import { CalendarFeed, User } from './db/models';
import { Ctx } from './services/base';
import { refreshFeed } from './services/ics';
import { startEmbeddedPostgres } from './db/embedded';

async function reminderLoop() {
  try {
    const result = await deliverDueReminders();
    if (result.scanned) console.log(`[scheduler] reminders scanned=${result.scanned} sent=${result.sent} failed=${result.failed}`);
  } catch (err: any) {
    console.error('[scheduler] reminder tick failed', err?.message || err);
  }
}

async function feedLoop() {
  try {
    const feeds = await CalendarFeed.findAll({ where: { enabled: true } });
    for (const feed of feeds) {
      const user = await User.findByPk(feed.get('userId') as number);
      if (!user) continue;
      const ctx: Ctx = { userId: user.get('id') as number, tz: user.get('timezone') as string, actor: 'system', weekStart: user.get('weekStart') as number };
      await refreshFeed(ctx, feed.get('uid') as string);
    }
    if (feeds.length) console.log(`[scheduler] feeds refreshed=${feeds.length}`);
  } catch (err: any) {
    console.error('[scheduler] feed refresh failed', err?.message || err);
  }
}

async function main() {
  if (process.env.PG_EMBEDDED === '1') {
    await startEmbeddedPostgres(process.env.DB_NAME || 'workbench');
  }
  await sequelize.authenticate();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[api] listening on http://localhost:${config.port} (${config.env})`);
  });

  const pushReady = initPush();
  if (!pushReady) console.log('[push] VAPID 未配置，提醒仅记入应用内提醒列表');

  if (config.scheduler.enabled) {
    setInterval(reminderLoop, config.scheduler.reminderTickMs);
    setInterval(feedLoop, config.scheduler.feedRefreshMs);
    void reminderLoop();
    console.log(`[scheduler] started (reminder every ${config.scheduler.reminderTickMs}ms)`);
  }

  const shutdown = async () => {
    console.log('[api] shutting down');
    server.close();
    await sequelize.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[api] failed to start', err);
    process.exit(1);
  });
}
