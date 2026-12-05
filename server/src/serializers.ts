import { Ctx } from './services/base';
import { dayKey, formatInTz, formatTimeInTz } from './lib/time';

export const TASK_STATUS_NAMES = [
  'not_started', // 0
  'in_progress', // 1
  'done', // 2
  'archived', // 3
  'waiting', // 4
  'cancelled', // 5
  'planned', // 6
  'in_review', // 7 —— 本项目扩展：待验收
] as const;

export type TaskStatusName = (typeof TASK_STATUS_NAMES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatusName, string> = {
  not_started: '待做',
  in_progress: '进行中',
  waiting: '等待',
  in_review: '待验收',
  done: '完成',
  cancelled: '取消',
  archived: '归档',
  planned: '已排期',
};

export function statusCodeOf(name: string): number {
  const idx = TASK_STATUS_NAMES.indexOf(name as TaskStatusName);
  return idx >= 0 ? idx : 0;
}

export function statusNameOf(code: number): TaskStatusName {
  return TASK_STATUS_NAMES[code] ?? 'not_started';
}

const PRIORITY_NAMES = ['low', 'medium', 'high'] as const;

/** 让普通对象也能被 serializer 读取（用于已展开的聚合查询结果） */
export function rowLike(plain: Record<string, unknown>) {
  return { get: (key: string) => (plain as any)[key] } as any;
}
export function priorityName(code: number | null | undefined): string {
  return PRIORITY_NAMES[code ?? 0] ?? 'low';
}

export function priorityCode(name: string): number {
  const idx = PRIORITY_NAMES.indexOf(name as (typeof PRIORITY_NAMES)[number]);
  return idx >= 0 ? idx : 0;
}

function isoOrNull(value: unknown): string | null {  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function recurrenceOf(row: any) {
  const weekdaysRaw = row.get('recurrenceWeekdays');
  let weekdays: number[] | null = null;
  if (weekdaysRaw) {
    try {
      weekdays = JSON.parse(weekdaysRaw);
    } catch {
      weekdays = null;
    }
  }
  return {
    type: (row.get('recurrenceType') as string) || 'none',
    interval: (row.get('recurrenceInterval') as number) ?? null,
    weekdays,
    monthDay: (row.get('recurrenceMonthDay') as number) ?? null,
    weekOfMonth: (row.get('recurrenceWeekOfMonth') as number) ?? null,
    weekday: (row.get('recurrenceWeekday') as number) ?? null,
    endDate: row.get('recurrenceEndDate') ? formatInTz(row.get('recurrenceEndDate') as Date, null, 'YYYY-MM-DD') : null,
    endCount: (row.get('recurrenceEndCount') as number) ?? null,
    completionBased: Boolean(row.get('completionBased')),
  };
}

export function serializeTask(row: any, ctx: Ctx, extra: Record<string, unknown> = {}) {
  const tz = ctx.tz;
  const startDate = row.get('startDate') as Date | null;
  const dueDate = row.get('dueDate') as Date | null;
  const code = row.get('status') as number;
  const tags = (row.get('tags') as string[]) || [];
  return {
    uid: row.get('uid') as string,
    name: row.get('name') as string,
    note: (row.get('note') as string) || '',
    status: statusNameOf(code),
    statusCode: code,
    statusLabel: TASK_STATUS_LABELS[statusNameOf(code)],
    priority: priorityName(row.get('priority') as number),
    tags: Array.isArray(tags) ? tags : [],
    projectUid: (row.get('projectUid') as string) || null,
    projectId: (row.get('projectId') as number) || null,
    parentUid: (row.get('parentUid') as string) || null,
    isChecklistItem: Boolean(row.get('isChecklistItem')),
    startDate: startDate ? dayKey(startDate, tz) : null,
    startTime: startDate && row.get('startHasTime') ? formatTimeInTz(startDate, tz) : null,
    startHasTime: Boolean(row.get('startHasTime')),
    startAt: isoOrNull(startDate),
    dueDate: dueDate ? dayKey(dueDate, tz) : null,
    dueTime: dueDate && row.get('dueHasTime') ? formatTimeInTz(dueDate, tz) : null,
    dueHasTime: Boolean(row.get('dueHasTime')),
    dueAt: isoOrNull(dueDate),
    deferUntil: isoOrNull(row.get('deferUntil')),
    reminderAt: isoOrNull(row.get('reminderAt')),
    reminderOffset: (row.get('reminderOffset') as string) || null,
    reminderSentAt: isoOrNull(row.get('reminderSentAt')),
    estimatedMinutes: (row.get('estimatedMinutes') as number) ?? null,
    recurrence: recurrenceOf(row),
    seriesUid: (row.get('seriesUid') as string) || null,
    deliveryAt: isoOrNull(row.get('deliveryAt')),
    completedAt: isoOrNull(row.get('completedAt')),
    cancelledAt: isoOrNull(row.get('cancelledAt')),
    archivedAt: isoOrNull(row.get('archivedAt')),
    deletedAt: isoOrNull(row.get('deletedAt')),
    sourceInboxUid: (row.get('sourceInboxUid') as string) || null,
    sortOrder: (row.get('sortOrder') as number) ?? 0,
    revision: (row.get('revision') as number) ?? 1,
    createdAt: isoOrNull(row.get('created_at')),
    updatedAt: isoOrNull(row.get('updated_at')),
    ...extra,
  };
}

export function serializeProject(row: any, extra: Record<string, unknown> = {}) {
  return {
    uid: row.get('uid') as string,
    name: row.get('name') as string,
    description: (row.get('description') as string) || '',
    status: (row.get('status') as string) || 'not_started',
    type: row.get('isMaintenance') ? 'ongoing' : 'delivery',
    isMaintenance: Boolean(row.get('isMaintenance')),
    areaId: (row.get('areaId') as number) ?? null,
    nextStepText: (row.get('nextStepText') as string) || '',
    nextTaskUid: (row.get('nextTaskUid') as string) || null,
    wipLimit: (row.get('wipLimit') as number) ?? null,
    pinned: Boolean(row.get('pinToSidebar')),
    pinOrder: (row.get('pinOrder') as number) ?? 0,
    color: (row.get('color') as string) || null,
    templateKey: (row.get('templateKey') as string) || null,
    riskNote: (row.get('riskNote') as string) || '',
    archivedAt: isoOrNull(row.get('archivedAt')),
    lastReviewAt: isoOrNull(row.get('lastReviewAt')),
    nextReviewAt: isoOrNull(row.get('nextReviewAt')),
    reviewCadenceDays: (row.get('reviewCadenceDays') as number) ?? null,
    revision: (row.get('revision') as number) ?? 1,
    createdAt: isoOrNull(row.get('created_at')),
    updatedAt: isoOrNull(row.get('updated_at')),
    ...extra,
  };
}

export function serializeNote(row: any, extra: Record<string, unknown> = {}) {
  return {
    uid: row.get('uid') as string,
    title: row.get('title') as string,
    bodyMarkdown: (row.get('bodyMarkdown') as string) || '',
    noteType: (row.get('noteType') as string) || 'note',
    projectUid: (row.get('projectUid') as string) || null,
    groupName: (row.get('groupName') as string) || null,
    groupOrder: (row.get('groupOrder') as number) ?? 0,
    templateKey: (row.get('templateKey') as string) || null,
    currentRevision: (row.get('currentRevision') as number) ?? 1,
    sourceRefs: (row.get('sourceRefs') as unknown[]) || [],
    revision: (row.get('revision') as number) ?? 1,
    createdAt: isoOrNull(row.get('created_at')),
    updatedAt: isoOrNull(row.get('updated_at')),
    ...extra,
  };
}

export function serializeInbox(row: any, extra: Record<string, unknown> = {}) {
  return {
    uid: row.get('uid') as string,
    title: (row.get('title') as string) || '',
    content: (row.get('content') as string) || '',
    link: (row.get('link') as string) || null,
    attachments: (row.get('attachments') as unknown[]) || [],
    tags: (row.get('tags') as unknown[]) || [],
    status: (row.get('status') as string) || 'inbox',
    pinned: Boolean(row.get('pinned')),
    convertedType: (row.get('convertedType') as string) || null,
    convertedUid: (row.get('convertedUid') as string) || null,
    revision: (row.get('revision') as number) ?? 1,
    createdAt: isoOrNull(row.get('created_at')),
    updatedAt: isoOrNull(row.get('updated_at')),
    ...extra,
  };
}

export function serializeEvent(row: any, ctx: Ctx, extra: Record<string, unknown> = {}) {
  const start = row.get('startAt') as Date;
  const end = row.get('endAt') as Date | null;
  return {
    uid: row.get('uid') as string,
    title: row.get('title') as string,
    description: (row.get('description') as string) || '',
    location: (row.get('location') as string) || '',
    allDay: Boolean(row.get('allDay')),
    startAt: isoOrNull(start),
    endAt: isoOrNull(end),
    startDate: dayKey(start, ctx.tz),
    startTime: row.get('allDay') ? null : formatTimeInTz(start, ctx.tz),
    endDate: end ? dayKey(end, ctx.tz) : null,
    endTime: end && !row.get('allDay') ? formatTimeInTz(end, ctx.tz) : null,
    timezone: (row.get('timezone') as string) || ctx.tz,
    source: (row.get('source') as string) || 'local',
    projectUid: (row.get('projectUid') as string) || null,
    seriesUid: (row.get('seriesUid') as string) || null,
    recurrence: {
      type: (row.get('recurrenceType') as string) || 'none',
      interval: (row.get('recurrenceInterval') as number) ?? null,
      weekdays: row.get('recurrenceWeekdays') ? JSON.parse(row.get('recurrenceWeekdays') as string) : null,
      monthDay: (row.get('recurrenceMonthDay') as number) ?? null,
      endDate: row.get('recurrenceEndDate') ? dayKey(row.get('recurrenceEndDate') as Date, ctx.tz) : null,
    },
    reminderAt: isoOrNull(row.get('reminderAt')),
    reminderOffset: (row.get('reminderOffset') as string) || null,
    revision: (row.get('revision') as number) ?? 1,
    editable: (row.get('source') as string) === 'local',
    createdAt: isoOrNull(row.get('created_at')),
    updatedAt: isoOrNull(row.get('updated_at')),
    ...extra,
  };
}
