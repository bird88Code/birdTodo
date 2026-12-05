import { Op, Transaction } from 'sequelize';
import { sequelize } from '../db/models';
import { PushSubscription, ReminderDelivery, Task, CalendarEvent } from '../db/models';
import { Ctx } from './base';
import { dayjs } from '../lib/time';
import webpush from 'web-push';
import { config } from '../config';

export function initPush() {
  if (config.push.publicKey && config.push.privateKey) {
    webpush.setVapidDetails(config.push.subject, config.push.publicKey, config.push.privateKey);
    return true;
  }
  return false;
}

export function pushConfigured() {
  return Boolean(config.push.publicKey && config.push.privateKey);
}

export async function cancelReminders(
  tx: Transaction,
  ctx: Ctx,
  subjectType: 'task' | 'event',
  subjectUid: string
) {
  await ReminderDelivery.update(
    { state: 'cancelled' },
    { where: { userId: ctx.userId, subjectType, subjectUid, state: 'pending' }, transaction: tx }
  );
}

/**
 * 按主体重排提醒。已投递的记录保留，未投递的取消后按新时刻重建。
 * businessKey 保证同一设备同一实例同一时刻只有一条投递记录。
 */
export async function scheduleReminder(
  tx: Transaction,
  ctx: Ctx,
  params: {
    subjectType: 'task' | 'event';
    subjectUid: string;
    occurrenceKey?: string;
    fireAt: Date | null;
    title: string;
    body?: string | null;
  }
) {
  await cancelReminders(tx, ctx, params.subjectType, params.subjectUid);
  if (!params.fireAt) return { created: 0 };
  if (dayjs(params.fireAt).valueOf() < Date.now() - 5 * 60 * 1000) {
    // 明显过期的计划不再创建
    return { created: 0 };
  }

  const subs = await PushSubscription.findAll({ where: { userId: ctx.userId }, transaction: tx });
  const occurrence = params.occurrenceKey || 'single';
  const fireIso = dayjs(params.fireAt).toISOString();
  const rows = (subs.length ? subs : [null]).map((sub: any) => ({
    userId: ctx.userId,
    subjectType: params.subjectType,
    subjectUid: params.subjectUid,
    occurrenceKey: occurrence,
    fireAt: params.fireAt as Date,
    title: params.title,
    body: params.body ?? null,
    state: 'pending',
    attempts: 0,
    subscriptionUid: sub ? (sub.get('uid') as string) : null,
    businessKey: `${params.subjectType}:${params.subjectUid}:${occurrence}:${fireIso}:${sub ? sub.get('uid') : 'inapp'}`,
  }));

  for (const row of rows) {
    await ReminderDelivery.findOrCreate({
      where: { businessKey: row.businessKey },
      defaults: row,
      transaction: tx,
    });
  }
  return { created: rows.length };
}

/** 新设备订阅后，为未来提醒补齐该设备的待投递记录 */
export async function backfillSubscription(ctx: Ctx, subscriptionUid: string) {
  const now = new Date();
  const subs = [subscriptionUid];
  const tasks = await Task.findAll({
    where: { userId: ctx.userId, reminderAt: { [Op.gt]: now }, deletedAt: null },
  });
  for (const task of tasks) {
    const fireAt = task.get('reminderAt') as Date;
    const key = `${fireAt.toISOString()}`;
    for (const sub of subs) {
      await ReminderDelivery.findOrCreate({
        where: { businessKey: `task:${task.get('uid')}:single:${key}:${sub}` },
        defaults: {
          userId: ctx.userId,
          subjectType: 'task',
          subjectUid: task.get('uid') as string,
          occurrenceKey: 'single',
          fireAt,
          title: task.get('name') as string,
          state: 'pending',
          subscriptionUid: sub,
          businessKey: `task:${task.get('uid')}:single:${key}:${sub}`,
        },
      });
    }
  }
  const events = await CalendarEvent.findAll({
    where: { userId: ctx.userId, reminderAt: { [Op.gt]: now }, deletedAt: null, source: 'local' },
  });
  for (const event of events) {
    const fireAt = event.get('reminderAt') as Date;
    const key = fireAt.toISOString();
    await ReminderDelivery.findOrCreate({
      where: { businessKey: `event:${event.get('uid')}:single:${key}:${subscriptionUid}` },
      defaults: {
        userId: ctx.userId,
        subjectType: 'event',
        subjectUid: event.get('uid') as string,
        occurrenceKey: 'single',
        fireAt,
        title: event.get('title') as string,
        state: 'pending',
        subscriptionUid: subscriptionUid,
        businessKey: `event:${event.get('uid')}:single:${key}:${subscriptionUid}`,
      },
    });
  }
}

/**
 * 每分钟扫描到期提醒。单个设备单次提醒只发一条；失败按次数重试。
 * 返回本次处理统计，便于诊断日志。
 */
export async function deliverDueReminders(now = new Date()) {
  const due = await ReminderDelivery.findAll({
    where: { state: 'pending', fireAt: { [Op.lte]: now } },
    order: [['fireAt', 'ASC']],
    limit: 100,
  });

  let sent = 0;
  let failed = 0;
  for (const delivery of due) {
    const attempts = (delivery.get('attempts') as number) + 1;
    const uid = delivery.get('subscriptionUid') as string | null;
    try {
      if (!uid || !pushConfigured()) {
        // 没有设备订阅或未配置 VAPID 时保留应用内提醒记录，直接标记已处理
        await delivery.update({ state: 'sent', sentAt: new Date(), attempts, lastError: uid ? 'push_not_configured' : 'in_app_only' });
        sent += 1;
        continue;
      }
      const sub = await PushSubscription.findOne({ where: { uid, userId: delivery.get('userId') as number } });
      if (!sub) {
        await delivery.update({ state: 'failed', attempts, lastError: 'subscription_missing' });
        failed += 1;
        continue;
      }
      const payload = JSON.stringify({
        title: delivery.get('title'),
        body: delivery.get('body') || '',
        subjectType: delivery.get('subjectType'),
        subjectUid: delivery.get('subjectUid'),
        deliveryUid: delivery.get('uid') || delivery.get('id'),
      });
      await webpush.sendNotification(
        {
          endpoint: sub.get('endpoint') as string,
          keys: sub.get('keys') as any,
        },
        payload
      );
      await delivery.update({ state: 'sent', sentAt: new Date(), attempts, lastError: null });
      sent += 1;
    } catch (err: any) {
      const statusCode = err?.statusCode;
      const retryable = attempts < 3 && statusCode !== 410 && statusCode !== 404;
      await delivery.update({
        state: retryable ? 'pending' : 'failed',
        attempts,
        lastError: String(err?.message || err).slice(0, 500),
      });
      if (!retryable) failed += 1;
    }
  }
  return { scanned: due.length, sent, failed };
}

export async function listReminders(ctx: Ctx, filter: 'upcoming' | 'sent' | 'all') {
  const where: any = { userId: ctx.userId };
  if (filter === 'upcoming') where.state = 'pending';
  if (filter === 'sent') where.state = { [Op.in]: ['sent', 'failed'] };
  const rows = await ReminderDelivery.findAll({ where, order: [['fireAt', 'ASC']], limit: 200 });
  return rows.map((r) => ({
    id: r.get('id') as number,
    subjectType: r.get('subjectType') as string,
    subjectUid: r.get('subjectUid') as string,
    fireAt: (r.get('fireAt') as Date).toISOString(),
    title: r.get('title') as string,
    body: (r.get('body') as string) || '',
    state: r.get('state') as string,
    attempts: r.get('attempts') as number,
    lastError: (r.get('lastError') as string) || null,
    sentAt: r.get('sentAt') ? (r.get('sentAt') as Date).toISOString() : null,
  }));
}

export async function schedulerStats(ctx: Ctx) {
  const [pending] = await sequelize.query(
    `SELECT count(*)::int AS n FROM reminder_deliveries WHERE user_id = :userId AND state = 'pending'`,
    { replacements: { userId: ctx.userId } }
  );
  const [failed] = await sequelize.query(
    `SELECT count(*)::int AS n FROM reminder_deliveries WHERE user_id = :userId AND state = 'failed'`,
    { replacements: { userId: ctx.userId } }
  );
  return { pending: (pending as any)[0]?.n ?? 0, failed: (failed as any)[0]?.n ?? 0 };
}
