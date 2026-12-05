import { Op, Transaction } from 'sequelize';
import { CalendarEvent, CalendarFeed, EventException, Project, Task } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { newUid } from '../lib/auth';
import { serializeEvent, serializeTask } from '../serializers';
import { projectUidMap, OPEN_STATUSES } from './tasks';
import { dayKey, formatInTz, resolveReminderAt, zonedDayStart, formatTimeInTz } from '../lib/time';
import { parseDateValue } from '../lib/dates';
import { occurrencesBetween, RecurrenceRule, toDateString } from '../lib/recurrence';
import { cancelReminders, scheduleReminder } from './reminders';

export interface CalendarQuery {
  from: string;
  to: string;
  projectUid?: string;
  includeExternal?: boolean;
  showCompleted?: boolean;
}

function ruleOf(row: any): RecurrenceRule {
  let weekdays: number[] | null = null;
  const raw = row.get('recurrenceWeekdays');
  if (raw) {
    try {
      weekdays = JSON.parse(raw);
    } catch {
      weekdays = null;
    }
  }
  return {
    type: (row.get('recurrenceType') as RecurrenceRule['type']) || 'none',
    interval: row.get('recurrenceInterval') as number,
    weekdays,
    monthDay: row.get('recurrenceMonthDay') as number,
    endDate: row.get('recurrenceEndDate') ? toDateString(row.get('recurrenceEndDate') as Date) : null,
  };
}

/**
 * 统一范围查询：任务排期投影、截止标记、本地日程、外部订阅日程。
 * 前闭后开；每个条目带 kind、原记录 UID、可编辑性与版本。
 */
export async function getCalendarRange(ctx: Ctx, query: CalendarQuery) {
  const from = query.from;
  const to = query.to;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw ApiError.validation({ from: '日期需为 YYYY-MM-DD' });
  }
  const fromBound = zonedDayStart(from, ctx.tz);
  const toBound = zonedDayStart(to, ctx.tz);
  if (toBound <= fromBound) throw ApiError.validation({ to: '结束日期需晚于开始日期' });

  let projectId: number | null = null;
  if (query.projectUid) {
    const project = await Project.findOne({ where: { uid: query.projectUid, userId: ctx.userId } });
    if (!project) throw ApiError.notFound('项目不存在');
    projectId = project.get('id') as number;
  }

  const taskWhere: any = { userId: ctx.userId, deletedAt: null, isChecklistItem: false };
  if (projectId) taskWhere.projectId = projectId;
  if (!query.showCompleted) taskWhere.status = { [Op.in]: OPEN_STATUSES };

  const tasks = await Task.findAll({
    where: {
      ...taskWhere,
      [Op.or]: [
        { startDate: { [Op.gte]: fromBound, [Op.lt]: toBound } },
        { dueDate: { [Op.gte]: fromBound, [Op.lt]: toBound } },
        { startDate: { [Op.lt]: toBound }, recurrenceType: { [Op.ne]: 'none' } },
      ],
    },
    order: [['startDate', 'ASC NULLS LAST']],
    limit: 800,
  });

  const map = await projectUidMap(
    ctx,
    tasks.map((t) => t.get('projectId') as number)
  );

  const items: any[] = [];
  for (const task of tasks) {
    const projectUid = map.get(task.get('projectId') as number) ?? null;
    const serialized = serializeTask(task, ctx, { projectUid });
    const startDate = task.get('startDate') as Date | null;
    const dueDate = task.get('dueDate') as Date | null;
    const base = startDate ?? dueDate;

    if (startDate && startDate >= fromBound && startDate < toBound) {
      items.push({
        kind: 'task',
        date: dayKey(startDate, ctx.tz),
        hasTime: Boolean(task.get('startHasTime')),
        time: task.get('startHasTime') ? formatTimeInTz(startDate, ctx.tz) : null,
        task: serialized,
        editable: true,
        isDueMarker: false,
      });
    }

    const dueDiffers = dueDate && (!startDate || dayKey(dueDate, ctx.tz) !== dayKey(startDate, ctx.tz));
    if (dueDate && (dueDiffers || !startDate) && dueDate >= fromBound && dueDate < toBound) {
      items.push({
        kind: 'task_due',
        date: dayKey(dueDate, ctx.tz),
        hasTime: Boolean(task.get('dueHasTime')),
        time: task.get('dueHasTime') ? formatTimeInTz(dueDate, ctx.tz) : null,
        task: serialized,
        editable: true,
        isDueMarker: true,
      });
    }

    if (startDate && dueDate && dayKey(dueDate, ctx.tz) === dayKey(startDate, ctx.tz)) {
      const idx = items.findIndex((i) => i.kind === 'task' && i.date === dayKey(startDate, ctx.tz) && i.task.uid === serialized.uid);
      if (idx >= 0) items[idx].task = { ...serialized, sameDayDue: true };
    }

    // 重复任务：把系列后续实例投影到日历（只读），当前实例仍可编辑
    const rule = ruleOf(task);
    if (rule.type !== 'none' && base) {
      const anchor = (task.get('seriesAnchor') as string) || dayKey(base, ctx.tz);
      const lastKey = base ? dayKey(base, ctx.tz) : anchor;
      const projected = occurrencesBetween(rule, from, to.slice(0, 10), anchor).filter((d) => d > lastKey);
      for (const date of projected.slice(0, 12)) {
        items.push({
          kind: 'task_projection',
          date,
          hasTime: Boolean(task.get('startHasTime')),
          time: task.get('startHasTime') ? formatTimeInTz(startDate!, ctx.tz) : null,
          task: serialized,
          editable: false,
          isDueMarker: false,
        });
      }
    }
  }

  const eventWhere: any = {
    userId: ctx.userId,
    deletedAt: null,
    source: 'local',
    [Op.or]: [
      { startAt: { [Op.lt]: toBound }, endAt: { [Op.gt]: fromBound } },
      { startAt: { [Op.gte]: fromBound, [Op.lt]: toBound } },
    ],
  };
  if (projectId) eventWhere.projectId = projectId;
  const events = await CalendarEvent.findAll({ where: eventWhere, order: [['startAt', 'ASC']], limit: 500 });

  const projectIdsForEvents = events.map((e) => e.get('projectId') as number);
  const eventProjectMap = await projectUidMap(ctx, projectIdsForEvents);

  for (const event of events) {
    const projectUid = eventProjectMap.get(event.get('projectId') as number) ?? null;
    const start = event.get('startAt') as Date;
    const end = (event.get('endAt') as Date | null) ?? start;
    const rule = ruleOf(event);
    const eventUid = event.get('uid') as string;

    if (rule.type !== 'none') {
      const anchor = (event.get('seriesUid') as string) ? dayKey(start, ctx.tz) : dayKey(start, ctx.tz);
      const dates = occurrencesBetween(rule, from, to.slice(0, 10), anchor);
      const exceptions = await EventException.findAll({ where: { seriesUid: eventUid, userId: ctx.userId } });
      const exMap = new Map(exceptions.map((e) => [e.get('occurrenceKey') as string, e]));
      for (const date of dates) {
        const ex = exMap.get(date);
        if (ex && ex.get('action') === 'deleted') continue;
        const payload = (ex?.get('payload') as any) || {};
        items.push({
          kind: 'event',
          date,
          hasTime: !event.get('allDay'),
          time: event.get('allDay') ? null : (payload.startTime as string) ?? formatTimeInTz(start, ctx.tz),
          event: serializeEvent(event, ctx, {
            projectUid,
            occurrenceDate: date,
            exception: ex ? { action: ex.get('action'), payload } : null,
          }),
          editable: true,
          isDueMarker: false,
        });
      }
      continue;
    }

    // 多日事件：每个相关日期一条，标记续接
    const startDay = dayKey(start, ctx.tz);
    const endDay = dayKey(end, ctx.tz);
    const cursorEnd = endDay;
    let cursor = startDay < from ? from : startDay;
    let guard = 0;
    while (cursor <= cursorEnd && cursor < to && guard < 90) {
      items.push({
        kind: 'event',
        date: cursor,
        hasTime: !event.get('allDay'),
        time: event.get('allDay') ? null : formatTimeInTz(start, ctx.tz),
        event: serializeEvent(event, ctx, {
          projectUid,
          continuesFrom: cursor !== startDay,
          continuesTo: cursor !== endDay,
        }),
        editable: true,
        isDueMarker: false,
      });
      cursor = toDateString(new Date(new Date(`${cursor}T00:00:00Z`).getTime() + 86400000));
      cursor = cursor.slice(0, 10);
      guard += 1;
    }
  }

  if (query.includeExternal !== false) {
    const feeds = await CalendarFeed.findAll({ where: { userId: ctx.userId, enabled: true } });
    for (const feed of feeds) {
      const cached = (feed.get('cachedEvents') as any[]) || [];
      for (const ev of cached) {
        if (!ev.start) continue;
        const startDay = String(ev.start).slice(0, 10);
        if (startDay >= to || startDay < from) continue;
        if (projectId) continue; // 项目日历只看本项目数据
        items.push({
          kind: 'feed_event',
          date: startDay,
          hasTime: !ev.allDay,
          time: ev.allDay ? null : ev.startTime || null,
          feedUid: feed.get('uid') as string,
          feedName: feed.get('name') as string,
          color: feed.get('color') as string,
          event: {
            uid: `feed:${feed.get('uid')}:${ev.uid}`,
            title: ev.title,
            startAt: ev.start,
            endAt: ev.end,
            allDay: Boolean(ev.allDay),
            source: 'ics',
            editable: false,
          },
          editable: false,
          isDueMarker: false,
        });
      }
    }
  }

  items.sort((a, b) => (a.date === b.date ? String(a.time || '').localeCompare(String(b.time || '')) : a.date.localeCompare(b.date)));

  return {
    from,
    to,
    projectUid: query.projectUid ?? null,
    timezone: ctx.tz,
    items,
    counts: {
      tasks: items.filter((i) => i.kind === 'task').length,
      dueMarkers: items.filter((i) => i.kind === 'task_due').length,
      events: items.filter((i) => i.kind === 'event').length,
      external: items.filter((i) => i.kind === 'feed_event').length,
      projections: items.filter((i) => i.kind === 'task_projection').length,
    },
  };
}

export interface EventInput {
  uid?: string;
  title?: string;
  description?: string;
  location?: string;
  start?: unknown;
  end?: unknown;
  allDay?: boolean;
  projectUid?: string | null;
  reminderOffset?: string | null;
  reminderAt?: unknown;
  recurrence?: Partial<RecurrenceRule> | null;
  scope?: 'single' | 'future';
  occurrenceDate?: string;
  baseRevision?: number;
  source?: 'local' | 'ics';
  externalUid?: string;
  feedId?: number;
  /** 备份恢复用：源记录 uid（与 projects/tasks/notes/inbox 的 legacyId 语义一致） */
  legacyId?: string | null;
}

export async function createEvent(ctx: Ctx, input: EventInput, tx?: Transaction) {
  if (!input.title?.trim()) throw ApiError.validation({ title: '日程标题必填' });
  if (!input.start) throw ApiError.validation({ start: '开始时间必填' });

  const run = async (trx: Transaction) => {
    const uid = input.uid?.trim() || newUid();
    const existing = await CalendarEvent.findOne({ where: { uid }, transaction: trx });
    if (existing) return existing;

    const allDay = Boolean(input.allDay);
    const start = parseDateValue(input.start, ctx.tz, allDay ? 'start_date' : 'event_start').value!;
    const end = input.end ? parseDateValue(input.end, ctx.tz, allDay ? 'event_end' : 'event_end').value : null;
    let projectId: number | null = null;
    if (input.projectUid) {
      const project = await Project.findOne({ where: { uid: input.projectUid, userId: ctx.userId }, transaction: trx });
      if (!project) throw ApiError.validation({ projectUid: '项目不存在' });
      projectId = project.get('id') as number;
    }

    const rule = input.recurrence ?? { type: 'none' as const };
    const reminderOffset = input.reminderOffset ?? null;
    const explicitReminder = input.reminderAt
      ? parseDateValue(input.reminderAt, ctx.tz, 'reminder_at').value
      : null;
    const reminderAt = reminderOffset ? resolveReminderAt(reminderOffset, start, explicitReminder) : explicitReminder;

    const event = await CalendarEvent.create(
      {
        uid,
        userId: ctx.userId,
        projectId,
        title: input.title!.trim(),
        description: input.description ?? null,
        location: input.location ?? null,
        startAt: start,
        endAt: end,
        allDay,
        timezone: ctx.tz,
        source: input.source ?? 'local',
        feedId: input.feedId ?? null,
        externalUid: input.externalUid ?? null,
        recurrenceType: rule.type ?? 'none',
        recurrenceInterval: rule.interval ?? null,
        recurrenceEndDate: rule.endDate ? parseDateValue(rule.endDate, ctx.tz, 'event_end').value : null,
        recurrenceWeekdays: rule.weekdays?.length ? JSON.stringify(rule.weekdays) : null,
        recurrenceMonthDay: rule.monthDay ?? null,
        seriesUid: (rule.type ?? 'none') !== 'none' ? uid : null,
        reminderAt,
        reminderOffset,
        legacyId: input.legacyId ?? null,
        revision: 1,
      },
      { transaction: trx }
    );

    await recordChange(trx, ctx, 'event', uid, 'create', 1, { uid, title: event.get('title') });
    if (reminderAt) {
      await scheduleReminder(trx, ctx, {
        subjectType: 'event',
        subjectUid: uid,
        fireAt: reminderAt,
        title: event.get('title') as string,
        body: (event.get('location') as string) || null,
      });
    }
    return event;
  };

  const event = tx ? await run(tx) : await withTransaction(run);
  return serializeEvent(event, ctx);
}

export async function updateEvent(ctx: Ctx, uid: string, input: EventInput) {
  return withTransaction(async (trx) => {
    const event = await CalendarEvent.findOne({ where: { uid, userId: ctx.userId }, transaction: trx, lock: true });
    if (!event) throw ApiError.notFound('日程不存在');
    if ((event.get('source') as string) !== 'local') throw ApiError.forbidden('外部订阅日程为只读');

    const currentRevision = event.get('revision') as number;
    if (typeof input.baseRevision === 'number' && input.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(serializeEvent(event, ctx));
    }

    // 单次例外：不改系列本身，写一条例外记录
    if (input.scope === 'single' && input.occurrenceDate) {
      const payload: any = {};
      if (input.start) {
        const parsed = parseDateValue(input.start, ctx.tz, 'event_start');
        if (parsed.value) {
          payload.startAt = parsed.value.toISOString();
          payload.startTime = formatTimeInTz(parsed.value, ctx.tz);
        }
      }
      if (input.title) payload.title = input.title;
      const [ex, created] = await EventException.findOrCreate({
        where: { seriesUid: event.get('seriesUid') || uid, occurrenceKey: input.occurrenceDate },
        defaults: {
          userId: ctx.userId,
          seriesUid: event.get('seriesUid') || uid,
          occurrenceKey: input.occurrenceDate,
          action: 'modified',
          payload,
        },
        transaction: trx,
      });
      if (!created) await ex.update({ action: 'modified', payload }, { transaction: trx });
      await recordChange(trx, ctx, 'event', uid, 'update', currentRevision, {
        event: 'occurrence_exception',
        occurrenceKey: input.occurrenceDate,
      });
      return serializeEvent(event, ctx, { exception: { action: 'modified', payload } });
    }

    const payload: any = { revision: currentRevision + 1 };
    if (input.title !== undefined) {
      if (!input.title.trim()) throw ApiError.validation({ title: '日程标题必填' });
      payload.title = input.title.trim();
    }
    if (input.description !== undefined) payload.description = input.description;
    if (input.location !== undefined) payload.location = input.location;
    if (input.allDay !== undefined) payload.allDay = input.allDay;
    if (input.start !== undefined) {
      const parsed = parseDateValue(input.start, ctx.tz, input.allDay ? 'start_date' : 'event_start');
      if (!parsed.value) throw ApiError.validation({ start: '开始时间不合法' });
      payload.startAt = parsed.value;
    }
    if (input.end !== undefined) {
      payload.endAt = parseDateValue(input.end, ctx.tz, 'event_end').value;
    }
    if (input.projectUid !== undefined) {
      if (!input.projectUid) payload.projectId = null;
      else {
        const project = await Project.findOne({ where: { uid: input.projectUid, userId: ctx.userId }, transaction: trx });
        if (!project) throw ApiError.validation({ projectUid: '项目不存在' });
        payload.projectId = project.get('id') as number;
      }
    }
    if (input.recurrence !== undefined) {
      const rule = input.recurrence ?? { type: 'none' as const };
      payload.recurrenceType = rule.type ?? 'none';
      payload.recurrenceInterval = rule.interval ?? null;
      payload.recurrenceEndDate = rule.endDate ? parseDateValue(rule.endDate, ctx.tz, 'event_end').value : null;
      payload.recurrenceWeekdays = rule.weekdays?.length ? JSON.stringify(rule.weekdays) : null;
      payload.recurrenceMonthDay = rule.monthDay ?? null;
      payload.seriesUid = payload.recurrenceType !== 'none' ? event.get('seriesUid') || uid : null;
      await EventException.destroy({ where: { seriesUid: uid, userId: ctx.userId }, transaction: trx });
    }
    if (input.reminderOffset !== undefined || input.reminderAt !== undefined || input.start !== undefined) {
      const offset = input.reminderOffset !== undefined ? input.reminderOffset : (event.get('reminderOffset') as string | null);
      const explicit = input.reminderAt
        ? parseDateValue(input.reminderAt, ctx.tz, 'reminder_at').value
        : (event.get('reminderAt') as Date | null);
      payload.reminderOffset = offset ?? null;
      payload.reminderAt = offset ? resolveReminderAt(offset, (payload.startAt as Date) ?? (event.get('startAt') as Date), explicit) : null;
    }

    await event.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'event', uid, 'update', payload.revision, {
      fields: Object.keys(payload).filter((k) => k !== 'revision'),
    });

    if (payload.reminderAt !== undefined || payload.startAt !== undefined) {
      const fireAt = (payload.reminderAt as Date | null) ?? null;
      if (fireAt) {
        await scheduleReminder(trx, ctx, {
          subjectType: 'event',
          subjectUid: uid,
          fireAt,
          title: event.get('title') as string,
        });
      } else {
        await cancelReminders(trx, ctx, 'event', uid);
      }
    }
    return serializeEvent(event, ctx);
  });
}

export async function deleteEvent(ctx: Ctx, uid: string, occurrenceDate?: string) {
  return withTransaction(async (trx) => {
    const event = await CalendarEvent.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!event) throw ApiError.notFound('日程不存在');
    if (occurrenceDate && (event.get('recurrenceType') as string) !== 'none') {
      await EventException.findOrCreate({
        where: { seriesUid: event.get('seriesUid') || uid, occurrenceKey: occurrenceDate },
        defaults: {
          userId: ctx.userId,
          seriesUid: event.get('seriesUid') || uid,
          occurrenceKey: occurrenceDate,
          action: 'deleted',
          payload: null,
        },
        transaction: trx,
      });
      await recordChange(trx, ctx, 'event', uid, 'update', (event.get('revision') as number) + 1, {
        event: 'occurrence_deleted',
        occurrenceKey: occurrenceDate,
      });
      return { uid, deletedOccurrence: occurrenceDate };
    }
    const revision = (event.get('revision') as number) + 1;
    await event.update({ deletedAt: new Date(), revision }, { transaction: trx });
    await cancelReminders(trx, ctx, 'event', uid);
    await recordChange(trx, ctx, 'event', uid, 'delete', revision, {});
    return { uid, deleted: true };
  });
}

export async function getEvent(ctx: Ctx, uid: string) {
  const event = await CalendarEvent.findOne({ where: { uid, userId: ctx.userId } });
  if (!event) throw ApiError.notFound('日程不存在');
  const exceptions = await EventException.findAll({ where: { seriesUid: event.get('seriesUid') || uid, userId: ctx.userId } });
  return serializeEvent(event, ctx, {
    exceptions: exceptions.map((e) => ({
      occurrenceKey: e.get('occurrenceKey'),
      action: e.get('action'),
      payload: e.get('payload'),
    })),
  });
}

/** 日历条目跳转所需：任务或日程的规范地址由前端拼 */
export function calendarDateOf(value: Date, tz: string) {
  return formatInTz(value, tz, 'YYYY-MM-DD');
}
