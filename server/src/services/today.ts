import { Op } from 'sequelize';
import { CalendarEvent, Task } from '../db/models';
import { Ctx } from './base';
import { OPEN_STATUSES } from './tasks';
import { projectUidMap } from './tasks';
import { serializeEvent, serializeTask } from '../serializers';
import { todayInTz, zonedDayEnd, zonedDayStart } from '../lib/time';
import { dayjs } from '../lib/time';

export interface TodayPayload {
  date: string;
  timezone: string;
  overdue: unknown[];
  plannedToday: unknown[];
  completedToday: unknown[];
  events: unknown[];
  counts: { overdue: number; today: number; completed: number; events: number };
}

/**
 * 今天视图：逾期单独一组；未完成且计划日或截止日为今天的进入今天要做；
 * 同一条任务同时符合两者时只出现一次并标注已逾期。
 */
export async function getToday(ctx: Ctx, date?: string): Promise<TodayPayload> {
  const day = date || todayInTz(ctx.tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw Object.assign(new Error('日期格式应为 YYYY-MM-DD'), { status: 422 });
  }
  const start = zonedDayStart(day, ctx.tz);
  const end = zonedDayEnd(day, ctx.tz);

  const now = new Date();
  const openTasks = await Task.findAll({
    where: {
      userId: ctx.userId,
      deletedAt: null,
      isChecklistItem: false,
      status: { [Op.in]: OPEN_STATUSES },
      // 延后显示（defer_until，规格 §5.1）：到期前不进「今天」；到点自动回来。
      // 列级 OR，避免与下面的日期范围 OR 互相覆盖。
      deferUntil: { [Op.or]: [{ [Op.is]: null }, { [Op.lte]: now }] },
      [Op.or]: [
        { startDate: { [Op.lte]: end } },
        { dueDate: { [Op.lte]: end } },
        { dueDate: null, startDate: null, created_at: { [Op.lt]: end } },
      ],
    },
    order: [
      ['dueDate', 'ASC NULLS LAST'],
      ['startDate', 'ASC NULLS LAST'],
      ['sortOrder', 'ASC'],
    ],
    limit: 400,
  });

  const completed = await Task.findAll({
    where: {
      userId: ctx.userId,
      deletedAt: null,
      status: 2,
      completedAt: { [Op.between]: [start, end] },
    },
    order: [['completedAt', 'DESC']],
    limit: 100,
  });

  const events = await CalendarEvent.findAll({
    where: {
      userId: ctx.userId,
      deletedAt: null,
      source: 'local',
      [Op.or]: [
        { startAt: { [Op.between]: [start, end] } },
        { [Op.and]: [{ startAt: { [Op.lt]: start } }, { endAt: { [Op.gt]: start } }] },
      ],
    },
    order: [['startAt', 'ASC']],
  });

  const map = await projectUidMap(
    ctx,
    [...openTasks, ...completed].map((t) => t.get('projectId') as number)
  );

  const seen = new Set<string>();
  const overdue: any[] = [];
  const plannedToday: any[] = [];

  for (const task of openTasks) {
    const uid = task.get('uid') as string;
    if (seen.has(uid)) continue;
    const startDate = task.get('startDate') as Date | null;
    const dueDate = task.get('dueDate') as Date | null;
    const isOverdue = Boolean(
      (dueDate && dueDate < start) || (!dueDate && startDate && startDate < start)
    );
    const isToday = Boolean(
      (startDate && startDate >= start && startDate <= end) || (dueDate && dueDate >= start && dueDate <= end)
    );
    // 无日期任务不进今天（在「全部待办」的无日期筛选里找）
    if (!isToday && !isOverdue) continue;
    seen.add(uid);
    const serialized = serializeTask(task, ctx, { projectUid: map.get(task.get('projectId') as number) ?? null });
    const enriched = { ...serialized, isOverdue, overdueDays: isOverdue ? overdueDays(dueDate ?? startDate, start) : 0 };
    if (isOverdue) overdue.push(enriched);
    if (isToday) plannedToday.push(enriched);
  }

  return {
    date: day,
    timezone: ctx.tz,
    overdue,
    plannedToday,
    completedToday: completed.map((t) =>
      serializeTask(t, ctx, { projectUid: map.get(t.get('projectId') as number) ?? null })
    ),
    events: events.map((e) => serializeEvent(e, ctx)),
    counts: {
      overdue: overdue.length,
      today: plannedToday.length,
      completed: completed.length,
      events: events.length,
    },
  };
}

function overdueDays(date: Date | null, dayStart: Date): number {
  if (!date) return 0;
  return Math.max(1, Math.floor((dayStart.getTime() - date.getTime()) / 86400000) + 1);
}

/** 项目「下一步」默认值刷新：从开放任务里取最靠前的一条 */
export async function deriveNextStep(ctx: Ctx, projectId: number) {
  const task = await Task.findOne({
    where: { userId: ctx.userId, projectId, status: { [Op.in]: OPEN_STATUSES }, deletedAt: null },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
  });
  return task ? { uid: task.get('uid') as string, name: task.get('name') as string } : null;
}

export function todayRange(ctx: Ctx, date?: string) {
  const day = date || todayInTz(ctx.tz);
  return {
    day,
    start: zonedDayStart(day, ctx.tz),
    end: zonedDayEnd(day, ctx.tz),
    weekLabel: dayjs(day).format('YYYY-MM-DD'),
  };
}
