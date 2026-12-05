import { Op, Transaction, WhereOptions } from 'sequelize';
import { Project, Task, TaskOccurrence, sequelize } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { newUid } from '../lib/auth';
import { dayjs, todayInTz, zonedDayStart, zonedDayEnd, resolveReminderAt, formatInTz } from '../lib/time';
import { parseDateValue } from '../lib/dates';
import { nextOccurrence, nextThreeOccurrences, RecurrenceRule } from '../lib/recurrence';
import { serializeTask, statusCodeOf, statusNameOf, priorityCode } from '../serializers';
import { cancelReminders, scheduleReminder } from './reminders';
import { pageSize } from './paging';

export const OPEN_STATUSES = [0, 1, 4, 6, 7];

export interface TaskInput {
  uid?: string;
  name?: string;
  note?: string | null;
  projectUid?: string | null;
  parentUid?: string | null;
  isChecklistItem?: boolean;
  status?: string;
  priority?: string;
  tags?: string[];
  start?: unknown;
  due?: unknown;
  deferUntil?: unknown;
  reminderOffset?: string | null;
  reminderAt?: unknown;
  estimatedMinutes?: number | null;
  recurrence?: Partial<RecurrenceRule> | null;
  sortOrder?: number;
  completedAt?: unknown;
  legacyId?: string;
  sourceInboxUid?: string;
}

export async function resolveProjectId(ctx: Ctx, projectUid?: string | null): Promise<number | null> {
  if (!projectUid) return null;
  const project = await Project.findOne({ where: { uid: projectUid, userId: ctx.userId } });
  if (!project) throw ApiError.validation({ projectUid: '项目不存在或不属于当前账号' });
  return project.get('id') as number;
}

export async function projectUidMap(ctx: Ctx, projectIds: number[]) {
  const ids = Array.from(new Set(projectIds.filter(Boolean)));
  if (!ids.length) return new Map<number, string>();
  const rows = await Project.findAll({ where: { id: { [Op.in]: ids }, userId: ctx.userId } });
  return new Map(rows.map((r) => [r.get('id') as number, r.get('uid') as string]));
}

function toRecurrenceColumns(recurrence: Partial<RecurrenceRule> | null | undefined) {
  if (!recurrence || !recurrence.type || recurrence.type === 'none') {
    return {
      recurrenceType: 'none',
      recurrenceInterval: null,
      recurrenceEndDate: null,
      recurrenceWeekday: null,
      recurrenceWeekdays: null,
      recurrenceMonthDay: null,
      recurrenceWeekOfMonth: null,
      recurrenceEndCount: null,
      completionBased: false,
    };
  }
  return {
    recurrenceType: recurrence.type,
    recurrenceInterval: recurrence.interval ?? 1,
    recurrenceEndDate: recurrence.endDate ? new Date(`${recurrence.endDate}T23:59:59Z`) : null,
    recurrenceWeekday: recurrence.weekday ?? null,
    recurrenceWeekdays: recurrence.weekdays && recurrence.weekdays.length ? JSON.stringify(recurrence.weekdays) : null,
    recurrenceMonthDay: recurrence.monthDay ?? null,
    recurrenceWeekOfMonth: recurrence.weekOfMonth ?? null,
    recurrenceEndCount:
      recurrence.endCount != null && Number(recurrence.endCount) > 0 ? Math.floor(Number(recurrence.endCount)) : null,
    completionBased: Boolean(recurrence.completionBased),
  };
}

function recurrenceRuleOf(task: any): RecurrenceRule {
  const raw = task.get('recurrenceWeekdays');
  let weekdays: number[] | null = null;
  if (raw) {
    try {
      weekdays = JSON.parse(raw);
    } catch {
      weekdays = null;
    }
  }
  return {
    type: (task.get('recurrenceType') as RecurrenceRule['type']) || 'none',
    interval: task.get('recurrenceInterval') as number,
    weekdays,
    monthDay: task.get('recurrenceMonthDay') as number,
    weekOfMonth: task.get('recurrenceWeekOfMonth') as number,
    weekday: task.get('recurrenceWeekday') as number,
    endDate: task.get('recurrenceEndDate')
      ? formatInTz(task.get('recurrenceEndDate') as Date, 'UTC', 'YYYY-MM-DD')
      : null,
    endCount: (task.get('recurrenceEndCount') as number) ?? null,
    completionBased: Boolean(task.get('completionBased')),
  };
}

function applyDateFields(payload: any, input: TaskInput, ctx: Ctx) {
  if ('start' in input) {
    const parsed = parseDateValue(input.start, ctx.tz, 'start_date');
    payload.startDate = parsed.value;
    payload.startHasTime = parsed.hasTime;
  }
  if ('due' in input) {
    const parsed = parseDateValue(input.due, ctx.tz, 'due_date');
    payload.dueDate = parsed.value;
    payload.dueHasTime = parsed.hasTime;
  }
  if ('deferUntil' in input) {
    payload.deferUntil = parseDateValue(input.deferUntil, ctx.tz, 'defer_until').value;
  }
  return payload;
}

function applyReminder(payload: any, input: TaskInput, existing?: any) {
  const offset = 'reminderOffset' in input ? input.reminderOffset : (existing?.get('reminderOffset') as string | null);
  const explicit =
    'reminderAt' in input
      ? parseDateValue(input.reminderAt, undefined, 'reminder_at').value
      : (existing?.get('reminderAt') as Date | null) ?? null;
  payload.reminderOffset = offset ?? null;
  if (!offset) {
    payload.reminderAt = 'reminderAt' in input ? explicit : null;
    return;
  }
  const base = (payload.dueDate as Date) ?? (payload.startDate as Date) ?? null;
  payload.reminderAt = resolveReminderAt(offset, base, explicit);
}

export async function createTask(ctx: Ctx, input: TaskInput, tx?: Transaction) {
  if (!input.name || !input.name.trim()) throw ApiError.validation({ name: '标题必填' });

  const run = async (trx: Transaction) => {
    const uid = input.uid?.trim() || newUid();
    const existing = await Task.findOne({ where: { uid }, transaction: trx });
    if (existing) {
      // 客户端稳定 uid：同一 uid 的重复创建直接返回已有记录（离线重放）
      if ((existing.get('userId') as number) === ctx.userId) {
        return { task: existing, created: false };
      }
      throw ApiError.validation({ uid: '该标识已被占用' });
    }

    const projectId = await resolveProjectId(ctx, input.projectUid);
    const payload: any = {
      uid,
      userId: ctx.userId,
      projectId,
      parentUid: input.parentUid || null,
      isChecklistItem: Boolean(input.isChecklistItem),
      name: input.name.trim(),
      note: input.note ?? null,
      status: input.status ? statusCodeOf(input.status) : 0,
      priority: input.priority ? priorityCode(input.priority) : 0,
      tags: input.tags ?? [],
      estimatedMinutes: input.estimatedMinutes ?? null,
      sortOrder: input.sortOrder ?? 0,
      seriesUid: null,
      seriesTimezone: ctx.tz,
      sourceInboxUid: input.sourceInboxUid ?? null,
      legacyId: input.legacyId ?? null,
      revision: 1,
    };
    applyDateFields(payload, input, ctx);
    applyReminder(payload, input);
    Object.assign(payload, toRecurrenceColumns(input.recurrence));
    if (payload.recurrenceType !== 'none') {
      payload.seriesUid = uid;
      const anchorDate = payload.startDate ?? payload.dueDate;
      payload.seriesAnchor = anchorDate ? formatInTz(anchorDate, ctx.tz, 'YYYY-MM-DD') : todayInTz(ctx.tz);
    }
    if (payload.status === 7) payload.deliveryAt = new Date();
    if (payload.status === 2) payload.completedAt = new Date();

    const task = await Task.create(payload, { transaction: trx });
    await recordChange(trx, ctx, 'task', uid, 'create', 1, { uid, name: payload.name });
    if (payload.reminderAt && OPEN_STATUSES.includes(payload.status)) {
      await scheduleReminder(trx, ctx, {
        subjectType: 'task',
        subjectUid: uid,
        fireAt: payload.reminderAt,
        title: payload.name,
      });
    }
    return { task, created: true };
  };

  const result = tx ? await run(tx) : await withTransaction(run);
  const projectUid = input.projectUid ?? null;
  return {
    created: result.created,
    task: serializeTask(result.task, ctx, { projectUid }),
  };
}

const UPDATABLE_KEYS: (keyof TaskInput)[] = [
  'name',
  'note',
  'projectUid',
  'parentUid',
  'priority',
  'tags',
  'start',
  'due',
  'deferUntil',
  'reminderOffset',
  'reminderAt',
  'estimatedMinutes',
  'recurrence',
  'sortOrder',
];

export async function updateTask(
  ctx: Ctx,
  uid: string,
  input: TaskInput & { baseRevision?: number; applySeries?: 'single' | 'future' },
  tx?: Transaction
) {
  const run = async (trx: Transaction) => {
    const task = await Task.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!task) throw ApiError.notFound('任务不存在');

    const currentRevision = task.get('revision') as number;
    if (typeof input.baseRevision === 'number' && input.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(await serializeWithProject(task, ctx));
    }

    const payload: any = {};
    if ('name' in input) {
      if (!input.name || !input.name.trim()) throw ApiError.validation({ name: '标题必填' });
      payload.name = input.name.trim();
    }
    if ('note' in input) payload.note = input.note;
    if ('projectUid' in input) payload.projectId = await resolveProjectId(ctx, input.projectUid);
    if ('parentUid' in input) payload.parentUid = input.parentUid || null;
    if ('priority' in input) payload.priority = priorityCode(input.priority || 'low');
    if ('tags' in input) payload.tags = input.tags ?? [];
    if ('estimatedMinutes' in input) payload.estimatedMinutes = input.estimatedMinutes;
    if ('sortOrder' in input) payload.sortOrder = input.sortOrder ?? 0;

    applyDateFields(payload, input, ctx);
    // 日期变化后按新的基准重算相对提醒
    const reminderTouched = 'reminderOffset' in input || 'reminderAt' in input || 'due' in input || 'start' in input;
    if (reminderTouched) {
      const merged = {
        ...task.get({ plain: true }),
        ...payload,
      };
      applyReminder(payload, input, { get: (k: string) => merged[k] } as any);
    }

    if ('recurrence' in input) {
      Object.assign(payload, toRecurrenceColumns(input.recurrence));
      payload.seriesUid = (payload.recurrenceType ?? task.get('recurrenceType')) !== 'none' ? task.get('seriesUid') || uid : null;
    }

    // 重复任务改日期必须明确「仅这次」还是「这次及以后」（规格 §4.1）。
    // 旧计划日在 update 之前捕获：occurrenceKey 与 plannedFor 都按改动前的实例算。
    const seriesChanged =
      ((task.get('recurrenceType') as string) || 'none') !== 'none' && ('start' in input || 'due' in input);
    const oldOccurrenceKey = seriesChanged ? await occurrenceKeyOf(task, ctx) : null;
    const oldPlannedFor = seriesChanged ? ((task.get('startDate') ?? task.get('dueDate')) as Date | null) : null;

    payload.revision = currentRevision + 1;
    await task.update(payload, { transaction: trx });

    if (seriesChanged && oldOccurrenceKey) {
      const newOccurrenceKey = await occurrenceKeyOf(task, ctx);
      if (input.applySeries === 'single' && newOccurrenceKey !== oldOccurrenceKey) {
        // 仅这次：旧实例写入例外记录，重复规则与系列锚点保持不变
        const [occ, created] = await TaskOccurrence.findOrCreate({
          where: { taskUid: uid, occurrenceKey: oldOccurrenceKey },
          defaults: {
            userId: ctx.userId,
            taskUid: uid,
            occurrenceKey: oldOccurrenceKey,
            plannedFor: oldPlannedFor,
            exception: { action: 'modified', from: oldOccurrenceKey, to: newOccurrenceKey },
          },
          transaction: trx,
        });
        if (!created && !occ.get('exception')) {
          await occ.update(
            {
              plannedFor: (occ.get('plannedFor') as Date | null) ?? oldPlannedFor,
              exception: { action: 'modified', from: oldOccurrenceKey, to: newOccurrenceKey },
            },
            { transaction: trx }
          );
        }
      } else if (input.applySeries === 'future' && newOccurrenceKey !== oldOccurrenceKey) {
        // 这次及以后：把系列锚点推进到新计划日，规则从新位置重新对齐
        await task.update({ seriesAnchor: newOccurrenceKey }, { transaction: trx });
      }
    }

    await recordChange(trx, ctx, 'task', uid, 'update', payload.revision, {
      fields: Object.keys(payload).filter((k) => k !== 'revision'),
    });

    if (reminderTouched || payload.name) {
      const fireAt = (payload.reminderAt ?? task.get('reminderAt')) as Date | null;
      const status = task.get('status') as number;
      if (fireAt && OPEN_STATUSES.includes(status)) {
        await scheduleReminder(trx, ctx, {
          subjectType: 'task',
          subjectUid: uid,
          fireAt,
          title: task.get('name') as string,
        });
      } else {
        await cancelReminders(trx, ctx, 'task', uid);
      }
    }
    return task;
  };

  const task = tx ? await run(tx) : await withTransaction(run);
  return serializeWithProject(task, ctx);
}

export async function serializeWithProject(task: any, ctx: Ctx) {
  const projectId = task.get('projectId') as number | null;
  const map = projectId ? await projectUidMap(ctx, [projectId]) : new Map();
  return serializeTask(task, ctx, { projectUid: projectId ? map.get(projectId) ?? null : null });
}

interface TransitionOptions {
  baseRevision?: number;
  cascadeSubtasks?: boolean;
  recurringMode?: 'advance' | 'this_only';
  completedAt?: unknown;
  actorNote?: string;
}

async function loadTaskForUpdate(ctx: Ctx, uid: string, trx: Transaction) {
  const task = await Task.findOne({ where: { uid, userId: ctx.userId }, transaction: trx, lock: true });
  if (!task) throw ApiError.notFound('任务不存在');
  return task;
}

async function occurrenceKeyOf(task: any, ctx: Ctx): Promise<string> {
  const start = task.get('startDate') as Date | null;
  const due = task.get('dueDate') as Date | null;
  const base = start ?? due;
  return base ? formatInTz(base, ctx.tz, 'YYYY-MM-DD') : todayInTz(ctx.tz);
}

async function completeRecurring(task: any, ctx: Ctx, trx: Transaction, opts: TransitionOptions) {
  const occurrenceKey = await occurrenceKeyOf(task, ctx);
  const rule = recurrenceRuleOf(task);
  const completedAt = opts.completedAt
    ? parseDateValue(opts.completedAt, ctx.tz, 'start_date').value ?? new Date()
    : new Date();

  const [record, created] = await TaskOccurrence.findOrCreate({
    where: { taskUid: task.get('uid') as string, occurrenceKey },
    defaults: {
      userId: ctx.userId,
      taskUid: task.get('uid') as string,
      occurrenceKey,
      plannedFor: task.get('startDate') ?? task.get('dueDate') ?? null,
      completedAt,
    },
    transaction: trx,
  });

  if (!created && record.get('completedAt')) {
    // 同一次实例已经完成（快速连点或双端并发）→ 幂等返回
    return { task, occurrenceKey, deduped: true };
  }
  if (!created) {
    await record.update({ completedAt }, { transaction: trx });
  }

  // 结束次数：累计完成实例数达到 endCount 后不再推进下一次，父任务直接置完成
  // （计数含刚完成的这一例，记录写入在上方，事务内可见）。
  const endCount = (task.get('recurrenceEndCount') as number | null) ?? null;
  if (endCount && endCount > 0) {
    const completedCount = await TaskOccurrence.count({
      where: { taskUid: task.get('uid') as string, completedAt: { [Op.ne]: null } },
      transaction: trx,
    });
    if (completedCount >= endCount) {
      const finishedRevision = (task.get('revision') as number) + 1;
      await task.update(
        { status: 2, completedAt, revision: finishedRevision, reminderAt: null, reminderOffset: null, deliveryAt: null },
        { transaction: trx }
      );
      await cancelReminders(trx, ctx, 'task', task.get('uid') as string);
      await recordChange(trx, ctx, 'task', task.get('uid') as string, 'update', finishedRevision, {
        event: 'recurrence_completed',
        occurrenceKey,
        next: null,
        seriesFinished: { endCount, completedCount },
      });
      return { task, occurrenceKey, deduped: false, next: null, seriesFinished: true };
    }
  }

  if (opts.recurringMode === 'this_only') {
    // 仅这次完成：与默认行为一致——保留规则、把父任务推进到下一次实例、
    // 完成历史按 occurrenceKey（实例）记录，下一次实例是全新的一天。
  }

  const anchor = (task.get('seriesAnchor') as string | null) || occurrenceKey;
  const base = rule.completionBased ? formatInTz(completedAt, ctx.tz) : occurrenceKey;
  const next = nextOccurrence(rule, base, anchor);

  const revision = (task.get('revision') as number) + 1;
  if (!next) {
    await task.update(
      { status: 2, completedAt, revision, reminderAt: null, reminderOffset: null, deliveryAt: null },
      { transaction: trx }
    );
  } else {
    const startHasTime = Boolean(task.get('startHasTime'));
    const dueHasTime = Boolean(task.get('dueHasTime'));
    const nextStart = task.get('startDate')
      ? parseDateValue({ date: next, time: startHasTime ? formatInTz(task.get('startDate') as Date, ctx.tz, 'HH:mm') : null }, ctx.tz, 'start_date').value
      : null;
    const nextDue = task.get('dueDate')
      ? parseDateValue({ date: next, time: dueHasTime ? formatInTz(task.get('dueDate') as Date, ctx.tz, 'HH:mm') : null }, ctx.tz, 'due_date').value
      : null;
    const offset = (task.get('reminderOffset') as string) || null;
    const reminderAt = offset ? resolveReminderAt(offset, nextDue ?? nextStart, null) : null;
    await task.update(
      {
        startDate: nextStart,
        dueDate: nextDue,
        status: nextStart ? 6 : 0,
        completedAt: null,
        reminderAt,
        revision,
        deliveryAt: null,
      },
      { transaction: trx }
    );
    if (reminderAt) {
      await scheduleReminder(trx, ctx, {
        subjectType: 'task',
        subjectUid: task.get('uid') as string,
        occurrenceKey: next,
        fireAt: reminderAt,
        title: task.get('name') as string,
      });
    } else {
      await cancelReminders(trx, ctx, 'task', task.get('uid') as string);
    }
  }

  await recordChange(trx, ctx, 'task', task.get('uid') as string, 'update', revision, {
    event: 'recurrence_completed',
    occurrenceKey,
    next: next ?? null,
  });

  return { task, occurrenceKey, deduped: false, next };
}

export async function transitionTask(
  ctx: Ctx,
  uid: string,
  action: 'complete' | 'reopen' | 'cancel' | 'archive' | 'restore' | 'delete' | 'in_review' | 'start' | 'wait',
  opts: TransitionOptions = {}
) {
  return withTransaction(async (trx) => {
    const task = await loadTaskForUpdate(ctx, uid, trx);
    const currentRevision = task.get('revision') as number;
    if (typeof opts.baseRevision === 'number' && opts.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(serializeTask(task, ctx));
    }
    const revision = currentRevision + 1;

    if (action === 'complete') {
      const children = await Task.findAll({
        where: { userId: ctx.userId, parentUid: uid, isChecklistItem: false, status: { [Op.in]: OPEN_STATUSES } },
        transaction: trx,
      });
      const isRecurring = (task.get('recurrenceType') as string) !== 'none';
      if (children.length && !opts.cascadeSubtasks && !isRecurring) {
        throw new ApiError(409, 'conflict', '存在未完成的子任务', {
          details: {
            reason: 'subtasks_pending',
            subtasks: children.map((c) => ({ uid: c.get('uid'), name: c.get('name') })),
          },
        });
      }
      if (children.length && opts.cascadeSubtasks) {
        // 级联完成包含检查项：检查项属于同一任务的完成标准
        const cascadeTargets = await Task.findAll({
          where: { userId: ctx.userId, parentUid: uid, status: { [Op.in]: OPEN_STATUSES } },
          transaction: trx,
        });
        for (const child of cascadeTargets) {
          await child.update({ status: 2, completedAt: new Date(), revision: (child.get('revision') as number) + 1 }, { transaction: trx });
          await recordChange(trx, ctx, 'task', child.get('uid') as string, 'update', (child.get('revision') as number), {
            event: 'cascade_complete',
            parentUid: uid,
          });
        }
      }

      if (isRecurring) {
        const res = await completeRecurring(task, ctx, trx, opts);
        return serializeWithProject(res.task, ctx);
      }

      await task.update({ status: 2, completedAt: new Date(), revision, deliveryAt: task.get('deliveryAt') ?? new Date() }, { transaction: trx });
      await cancelReminders(trx, ctx, 'task', uid);
      await recordChange(trx, ctx, 'task', uid, 'update', revision, { event: 'completed' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'reopen') {
      await task.update({ status: 0, completedAt: null, cancelledAt: null, archivedAt: null, revision }, { transaction: trx });
      await recordChange(trx, ctx, 'task', uid, 'update', revision, { event: 'reopened' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'cancel') {
      await task.update({ status: 5, cancelledAt: new Date(), revision }, { transaction: trx });
      await cancelReminders(trx, ctx, 'task', uid);
      await recordChange(trx, ctx, 'task', uid, 'update', revision, { event: 'cancelled' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'archive') {
      await task.update({ status: 3, archivedAt: new Date(), revision }, { transaction: trx });
      await cancelReminders(trx, ctx, 'task', uid);
      await recordChange(trx, ctx, 'task', uid, 'archive', revision, { event: 'archived' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'in_review') {
      await task.update({ status: 7, deliveryAt: new Date(), revision }, { transaction: trx });
      await recordChange(trx, ctx, 'task', uid, 'update', revision, { event: 'delivered', deliveryAt: new Date().toISOString() });
      return serializeWithProject(task, ctx);
    }

    if (action === 'start') {
      await task.update({ status: 1, revision }, { transaction: trx });
      await recordChange(trx, ctx, 'task', uid, 'update', revision, { event: 'started' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'wait') {
      await task.update({ status: 4, revision }, { transaction: trx });
      await recordChange(trx, ctx, 'task', uid, 'update', revision, { event: 'waiting' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'delete') {
      await task.update({ deletedAt: new Date(), revision }, { transaction: trx });
      await cancelReminders(trx, ctx, 'task', uid);
      await recordChange(trx, ctx, 'task', uid, 'delete', revision, { event: 'trashed' });
      return serializeWithProject(task, ctx);
    }

    if (action === 'restore') {
      await task.update({ deletedAt: null, status: task.get('status') === 3 ? 0 : task.get('status'), revision }, { transaction: trx });
      await recordChange(trx, ctx, 'task', uid, 'restore', revision, { event: 'restored' });
      return serializeWithProject(task, ctx);
    }

    throw ApiError.validation({ action: '不支持的操作' });
  });
}

export interface TaskFilters {
  scope?: 'all' | 'personal' | 'project';
  projectUid?: string;
  status?: string;
  dateFilter?: 'nodate' | 'overdue' | 'today' | 'recurring' | 'hasdate' | 'range';
  from?: string;
  to?: string;
  q?: string;
  tag?: string;
  parentUid?: string;
  includeDeleted?: boolean;
  includeChecklist?: boolean;
  cursor?: string;
  limit?: number;
  sort?: 'manual' | 'updated' | 'due' | 'created';
}

export function statusWhere(status?: string): any {
  if (!status || status === 'all') return undefined;
  if (status === 'open') return { [Op.in]: OPEN_STATUSES };
  if (status === 'history') return { [Op.in]: [2, 3, 5] };
  if (status === 'in_review') return 7;
  if (status === 'done') return 2;
  if (status === 'archived') return 3;
  if (status === 'cancelled') return 5;
  if (status === 'waiting') return 4;
  if (status === 'in_progress') return 1;
  if (status === 'planned') return 6;
  if (status === 'not_started') return 0;
  if (status.includes(',')) return { [Op.in]: status.split(',').map((s) => statusCodeOf(s.trim())) };
  return statusCodeOf(status);
}

export async function listTasks(ctx: Ctx, filters: TaskFilters) {
  const where: any = { userId: ctx.userId };
  const and: any[] = [];

  if (!filters.includeDeleted) where.deletedAt = null;
  if (!filters.includeChecklist && !filters.parentUid) where.isChecklistItem = false;
  if (filters.parentUid) where.parentUid = filters.parentUid;

  if (filters.scope === 'personal') and.push({ projectId: null });
  if (filters.scope === 'project') and.push({ projectId: { [Op.ne]: null } });
  if (filters.projectUid) {
    const projectId = await resolveProjectId(ctx, filters.projectUid);
    where.projectId = projectId;
  }
  if (filters.projectUid === '' || filters.projectUid === 'none') where.projectId = null;

  const statusClause = statusWhere(filters.status ?? 'open');
  if (statusClause !== undefined) where.status = statusClause;

  // 延后显示（defer_until，规格 §5.1）：到期前从主动视图隐藏，到点自动回来。
  // 只对默认的未完成视图生效；历史、归档、回收站与任务详情、搜索不受影响。
  if ((filters.status ?? 'open') === 'open') {
    and.push({ [Op.or]: [{ deferUntil: null }, { deferUntil: { [Op.lte]: new Date() } }] });
  }

  const today = todayInTz(ctx.tz);
  const dayStart = zonedDayStart(today, ctx.tz);
  const dayEnd = zonedDayEnd(today, ctx.tz);

  if (filters.dateFilter === 'nodate') {
    and.push({ startDate: null }, { dueDate: null });
  } else if (filters.dateFilter === 'overdue') {
    and.push({
      status: { [Op.in]: OPEN_STATUSES },
      [Op.or]: [
        { dueDate: { [Op.lt]: dayStart } },
        { [Op.and]: [{ dueDate: null }, { startDate: { [Op.lt]: dayStart } }] },
      ],
    });
  } else if (filters.dateFilter === 'today') {
    and.push({
      [Op.or]: [{ startDate: { [Op.between]: [dayStart, dayEnd] } }, { dueDate: { [Op.between]: [dayStart, dayEnd] } }],
    });
  } else if (filters.dateFilter === 'recurring') {
    and.push({ recurrenceType: { [Op.ne]: 'none' } });
  } else if (filters.dateFilter === 'hasdate') {
    and.push({ [Op.or]: [{ startDate: { [Op.ne]: null } }, { dueDate: { [Op.ne]: null } }] });
  } else if (filters.dateFilter === 'range' && filters.from && filters.to) {
    const from = zonedDayStart(filters.from, ctx.tz);
    const to = zonedDayStart(filters.to, ctx.tz);
    and.push({
      [Op.or]: [
        { startDate: { [Op.gte]: from, [Op.lt]: to } },
        { dueDate: { [Op.gte]: from, [Op.lt]: to } },
      ],
    });
  }

  if (filters.q) {
    const like = `%${filters.q.trim()}%`;
    and.push({ [Op.or]: [{ name: { [Op.iLike]: like } }, { note: { [Op.iLike]: like } }] });
  }
  if (filters.tag) {
    and.push(sequelize.literal(`tasks.tags @> ${sequelize.escape(JSON.stringify([filters.tag]))}::jsonb`));
  }

  if (and.length) where[Op.and] = and;

  const limit = pageSize(filters.limit);
  const order: any =
    filters.sort === 'updated'
      ? [['updated_at', 'DESC'], ['id', 'DESC']]
      : filters.sort === 'due'
      ? [['dueDate', 'ASC NULLS LAST'], ['id', 'ASC']]
      : filters.sort === 'created'
      ? [['id', 'DESC']]
      : [['sortOrder', 'ASC'], ['id', 'ASC']];

  if (filters.cursor) {
    where.id = { [Op.gt]: Number(filters.cursor) };
  }

  const rows = await Task.findAll({ where, order, limit: limit + 1 });
  const hasMore = rows.length > limit;
  const sliced = hasMore ? rows.slice(0, limit) : rows;
  const map = await projectUidMap(ctx, sliced.map((r) => r.get('projectId') as number));

  return {
    items: sliced.map((r) =>
      serializeTask(r, ctx, { projectUid: map.get(r.get('projectId') as number) ?? null })
    ),
    nextCursor: hasMore ? String(sliced[sliced.length - 1].get('id')) : null,
    total: sliced.length,
  };
}

export async function getTask(ctx: Ctx, uid: string) {
  const task = await Task.findOne({ where: { uid, userId: ctx.userId } });
  if (!task) throw ApiError.notFound('任务不存在');
  const subtasks = await Task.findAll({
    where: { userId: ctx.userId, parentUid: uid, deletedAt: null },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
  });
  const occurrences = await TaskOccurrence.findAll({
    where: { userId: ctx.userId, taskUid: uid },
    order: [['occurrenceKey', 'DESC']],
    limit: 20,
  });
  const rule = recurrenceRuleOf(task);
  const anchor = task.get('startDate')
    ? formatInTz(task.get('startDate') as Date, ctx.tz, 'YYYY-MM-DD')
    : todayInTz(ctx.tz);
  // 结束次数：预览最多只显示剩余次数；达到上限后不再显示下一次
  let preview: string[] = [];
  if (rule.type !== 'none') {
    preview = nextThreeOccurrences(rule, anchor, anchor);
    if (rule.endCount != null && rule.endCount > 0) {
      const completed = await TaskOccurrence.count({
        where: { taskUid: uid, completedAt: { [Op.ne]: null } },
      });
      preview = preview.slice(0, Math.max(0, rule.endCount - completed));
    }
  }
  return {
    ...(await serializeWithProject(task, ctx)),
    subtasks: subtasks
      .filter((s) => !s.get('isChecklistItem'))
      .map((s) => serializeTask(s, ctx, { projectUid: null })),
    checklist: subtasks
      .filter((s) => s.get('isChecklistItem'))
      .map((s) => serializeTask(s, ctx, { projectUid: null })),
    occurrences: occurrences.map((o) => ({
      occurrenceKey: o.get('occurrenceKey'),
      plannedFor: o.get('plannedFor') ? (o.get('plannedFor') as Date).toISOString() : null,
      completedAt: o.get('completedAt') ? (o.get('completedAt') as Date).toISOString() : null,
      skippedAt: o.get('skippedAt') ? (o.get('skippedAt') as Date).toISOString() : null,
      exception: o.get('exception') || null,
    })),
    recurrencePreview: preview,
  };
}

export interface BatchResult {
  uid: string;
  ok: boolean;
  error?: string;
  task?: unknown;
}

export async function batchTasks(
  ctx: Ctx,
  uids: string[],
  op:
    | { type: 'complete' }
    | { type: 'reschedule'; date: unknown }
    | { type: 'due'; date: unknown }
    | { type: 'assignProject'; projectUid: string | null }
    | { type: 'archive' }
    | { type: 'status'; status: string }
    | { type: 'priority'; priority: string }
): Promise<{ results: BatchResult[] }> {
  const results: BatchResult[] = [];
  for (const uid of uids) {
    try {
      if (op.type === 'complete') {
        const task = await transitionTask(ctx, uid, 'complete', { cascadeSubtasks: true });
        results.push({ uid, ok: true, task });
      } else if (op.type === 'reschedule') {
        const task = await updateTask(ctx, uid, { start: op.date });
        results.push({ uid, ok: true, task });
      } else if (op.type === 'due') {
        const task = await updateTask(ctx, uid, { due: op.date });
        results.push({ uid, ok: true, task });
      } else if (op.type === 'assignProject') {
        const task = await updateTask(ctx, uid, { projectUid: op.projectUid });
        results.push({ uid, ok: true, task });
      } else if (op.type === 'archive') {
        const task = await transitionTask(ctx, uid, 'archive');
        results.push({ uid, ok: true, task });
      } else if (op.type === 'status') {
        const map: Record<string, Parameters<typeof transitionTask>[2]> = {
          in_progress: 'start',
          in_review: 'in_review',
          waiting: 'wait',
          done: 'complete',
          cancelled: 'cancel',
          not_started: 'reopen',
        };
        const action = map[op.status];
        const task = action
          ? await transitionTask(ctx, uid, action, { cascadeSubtasks: true })
          : await updateTask(ctx, uid, {});
        results.push({ uid, ok: true, task });
      } else if (op.type === 'priority') {
        const task = await updateTask(ctx, uid, { priority: op.priority });
        results.push({ uid, ok: true, task });
      }
    } catch (err: any) {
      results.push({ uid, ok: false, error: err?.message || '操作失败' });
    }
  }
  return { results };
}

export async function listTrash(ctx: Ctx) {
  const tasks = await Task.findAll({
    where: { userId: ctx.userId, deletedAt: { [Op.ne]: null } },
    order: [['deletedAt', 'DESC']],
    limit: 100,
  });
  return {
    tasks: tasks.map((t) => serializeTask(t, ctx, { projectUid: null })),
  };
}

export function taskStatusSummary() {
  return {
    codes: OPEN_STATUSES.concat([2, 3, 5]),
    labels: {
      not_started: '待做',
      in_progress: '进行中',
      waiting: '等待',
      in_review: '待验收',
      done: '完成',
      cancelled: '取消',
      archived: '归档',
      planned: '已排期',
    },
    names: [0, 1, 2, 3, 4, 5, 6, 7].map((c) => ({ code: c, name: statusNameOf(c) })),
  };
}
