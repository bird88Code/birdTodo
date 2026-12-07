import ICAL from 'ical.js';
import { Op } from 'sequelize';
import { CalendarEvent, CalendarFeed } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { formatInTz } from '../lib/time';
import { newUid } from '../lib/auth';
import { getCalendarRange } from './calendar';

export interface ParsedIcsEvent {
  externalUid: string;
  title: string;
  description: string;
  location: string;
  start: Date;
  end: Date | null;
  allDay: boolean;
  rrule: string | null;
}

export function parseIcs(text: string): ParsedIcsEvent[] {
  let jcal: any;
  try {
    jcal = ICAL.parse(text);
  } catch (err: any) {
    throw ApiError.validation({ file: `ICS 解析失败：${err?.message || '格式不正确'}` });
  }
  const comp = new ICAL.Component(jcal);
  const vevents = comp.getAllSubcomponents('vevent');
  const out: ParsedIcsEvent[] = [];
  vevents.forEach((vevent: any, index: number) => {
    const event = new ICAL.Event(vevent);
    const dtstart = vevent.getFirstPropertyValue('dtstart');
    if (!dtstart) return;
    const allDay = dtstart.isDate === true;
    const start = dtstart.toJSDate();
    const dtend = vevent.getFirstPropertyValue('dtend') || vevent.getFirstPropertyValue('duration');
    const end = dtend && dtend.toJSDate ? dtend.toJSDate() : null;
    const rrule = vevent.getFirstPropertyValue('rrule');
    out.push({
      externalUid: (vevent.getFirstPropertyValue('uid') as string) || `imported-${index}`,
      title: (event.summary as string) || '未命名事件',
      description: (vevent.getFirstPropertyValue('description') as string) || '',
      location: (vevent.getFirstPropertyValue('location') as string) || '',
      start,
      end,
      allDay,
      rrule: rrule ? `FREQ=${rrule.freq}` : null,
    });
  });
  return out;
}

/**
 * ICS 导入：按 (来源, 外部 UID, 起始时刻) 识别重复。
 * 重复导入提示已存在，已导入数据保持可用。
 */
export async function importIcs(
  ctx: Ctx,
  text: string,
  options: { projectUid?: string; sourceLabel?: string } = {}
) {
  const parsed = parseIcs(text);
  const results = { created: 0, skipped: 0, errors: [] as string[], items: [] as any[] };

  await withTransaction(async (trx) => {
    let projectId: number | null = null;
    if (options.projectUid) {
      const { Project } = await import('../db/models');
      const project = await Project.findOne({ where: { uid: options.projectUid, userId: ctx.userId }, transaction: trx });
      if (!project) throw ApiError.validation({ projectUid: '项目不存在' });
      projectId = project.get('id') as number;
    }

    for (const ev of parsed) {
      try {
        const existing = await CalendarEvent.findOne({
          where: {
            userId: ctx.userId,
            externalUid: ev.externalUid,
            startAt: ev.start,
            source: 'local',
            deletedAt: null,
          },
          transaction: trx,
        });
        if (existing) {
          results.skipped += 1;
          results.items.push({ externalUid: ev.externalUid, title: ev.title, status: 'skipped', reason: '已导入过' });
          continue;
        }
        const uid = newUid();
        await CalendarEvent.create(
          {
            uid,
            userId: ctx.userId,
            projectId,
            title: ev.title,
            description: ev.description,
            location: ev.location,
            startAt: ev.start,
            endAt: ev.end,
            allDay: ev.allDay,
            timezone: ctx.tz,
            source: 'local',
            externalUid: ev.externalUid,
            recurrenceType: 'none',
            revision: 1,
          },
          { transaction: trx }
        );
        results.created += 1;
        results.items.push({ externalUid: ev.externalUid, title: ev.title, status: 'created', uid });
      } catch (err: any) {
        results.errors.push(`${ev.title}: ${err?.message || '导入失败'}`);
      }
    }
    await recordChange(trx, ctx, 'event', 'ics-import', 'create', null, {
      created: results.created,
      skipped: results.skipped,
      source: options.sourceLabel || 'ics',
    });
  });

  return results;
}

function fmtIcsDate(value: Date, allDay: boolean) {
  if (allDay) return `;VALUE=DATE:${formatInTz(value, 'UTC', 'YYYYMMDD')}`;
  return `:${formatInTz(value, 'UTC', 'YYYYMMDDTHHmmss')}Z`;
}

function fold(line: string) {
  // RFC 5545 每行不超过 75 字节，中文按 UTF-8 折行
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 73) return line;
  const chunks: string[] = [];
  let current = '';
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, 'utf8') > 72) {
      chunks.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  chunks.push(current);
  return chunks.join('\r\n ');
}

export async function exportIcs(ctx: Ctx, params: { from: string; to: string; projectUid?: string }) {
  const range = await getCalendarRange(ctx, {
    from: params.from,
    to: params.to,
    projectUid: params.projectUid,
    includeExternal: false,
    showCompleted: true,
  });

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//birdTodo//玄鸟待办//CN',
    'CALSCALE:GREGORIAN',
  ];

  // 保留已有的 ICS UID，避免订阅端将旧日程识别为新的条目。
  for (const item of range.items) {
    if (item.kind === 'feed_event') continue;
    if (item.kind === 'event') {
      const ev = item.event;
      const start = new Date(ev.startAt);
      const end = ev.endAt ? new Date(ev.endAt) : new Date(start.getTime() + 3600000);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${ev.uid}@workbench`);
      lines.push(fold(`SUMMARY:${ev.title}`));
      if (ev.description) lines.push(fold(`DESCRIPTION:${String(ev.description).replace(/\n/g, '\\n')}`));
      if (ev.location) lines.push(fold(`LOCATION:${ev.location}`));
      lines.push(`DTSTART${fmtIcsDate(start, ev.allDay)}`);
      lines.push(`DTEND${fmtIcsDate(end, ev.allDay)}`);
      if (ev.recurrence && ev.recurrence.type !== 'none') {
        const freq = ev.recurrence.type === 'daily' ? 'DAILY' : ev.recurrence.type === 'weekly' ? 'WEEKLY' : ev.recurrence.type === 'monthly' ? 'MONTHLY' : 'YEARLY';
        lines.push(`RRULE:FREQ=${freq};INTERVAL=${ev.recurrence.interval || 1}`);
      }
      lines.push('END:VEVENT');
    } else if (item.kind === 'task') {
      const task = item.task;
      const start = new Date(task.startAt || task.dueAt);
      const end = new Date(start.getTime() + 30 * 60000);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:task-${task.uid}@workbench`);
      lines.push(fold(`SUMMARY:[待办] ${task.name}`));
      if (task.note) lines.push(fold(`DESCRIPTION:${String(task.note).replace(/\n/g, '\\n')}`));
      lines.push(`DTSTART${fmtIcsDate(start, !item.hasTime)}`);
      lines.push(`DTEND${fmtIcsDate(end, !item.hasTime)}`);
      lines.push(`STATUS:${task.status === 'done' ? 'COMPLETED' : 'CONFIRMED'}`);
      lines.push('END:VEVENT');
    } else if (item.kind === 'task_due') {
      const task = item.task;
      const start = new Date(task.dueAt);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:task-due-${task.uid}-${item.date}@workbench`);
      lines.push(fold(`SUMMARY:[截止] ${task.name}`));
      lines.push(`DTSTART${fmtIcsDate(start, !item.hasTime)}`);
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export async function createFeed(
  ctx: Ctx,
  input: { name: string; url: string; color?: string; enabled?: boolean }
) {
  if (!/^https?:\/\//i.test(input.url || '')) throw ApiError.validation({ url: '订阅地址需为 http(s) 链接' });
  const feed = await withTransaction(async (trx) => {
    const created = await CalendarFeed.create(
      {
        uid: newUid(),
        userId: ctx.userId,
        name: input.name?.trim() || '外部日历',
        url: input.url,
        color: input.color || '#6366f1',
        enabled: input.enabled ?? true,
      },
      { transaction: trx }
    );
    await recordChange(trx, ctx, 'feed', created.get('uid') as string, 'create', null, { url: input.url });
    return created;
  });
  return serializeFeed(feed);
}

export function serializeFeed(feed: any) {
  return {
    uid: feed.get('uid') as string,
    name: feed.get('name') as string,
    url: feed.get('url') as string,
    color: feed.get('color') as string,
    enabled: Boolean(feed.get('enabled')),
    lastStatus: (feed.get('lastStatus') as string) || null,
    lastError: (feed.get('lastError') as string) || null,
    lastFetchedAt: feed.get('lastFetchedAt') ? (feed.get('lastFetchedAt') as Date).toISOString() : null,
    cachedCount: ((feed.get('cachedEvents') as any[]) || []).length,
  };
}

export async function listFeeds(ctx: Ctx) {
  const rows = await CalendarFeed.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] });
  return { items: rows.map(serializeFeed) };
}

export async function updateFeed(ctx: Ctx, uid: string, input: { name?: string; color?: string; enabled?: boolean; url?: string }) {
  const feed = await CalendarFeed.findOne({ where: { uid, userId: ctx.userId } });
  if (!feed) throw ApiError.notFound('订阅不存在');
  const payload: any = {};
  if (input.name !== undefined) payload.name = input.name;
  if (input.color !== undefined) payload.color = input.color;
  if (input.enabled !== undefined) payload.enabled = input.enabled;
  if (input.url !== undefined) {
    if (!/^https?:\/\//i.test(input.url)) throw ApiError.validation({ url: '订阅地址需为 http(s) 链接' });
    payload.url = input.url;
  }
  await feed.update(payload);
  return serializeFeed(feed);
}

export async function deleteFeed(ctx: Ctx, uid: string) {
  const feed = await CalendarFeed.findOne({ where: { uid, userId: ctx.userId } });
  if (!feed) throw ApiError.notFound('订阅不存在');
  await feed.destroy();
  return { uid, deleted: true };
}

/** 服务端拉取订阅；失败保留最后成功结果与更新时间 */
export async function refreshFeed(ctx: Ctx, uid: string) {
  const feed = await CalendarFeed.findOne({ where: { uid, userId: ctx.userId } });
  if (!feed) throw ApiError.notFound('订阅不存在');
  const url = feed.get('url') as string;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const parsed = parseIcs(text);
    const cached = parsed.slice(0, 500).map((ev) => ({
      uid: ev.externalUid,
      title: ev.title,
      start: ev.start.toISOString(),
      end: ev.end ? ev.end.toISOString() : null,
      allDay: ev.allDay,
      startTime: ev.allDay ? null : formatInTz(ev.start, ctx.tz, 'HH:mm'),
    }));
    await feed.update({
      cachedEvents: cached,
      lastStatus: 'ok',
      lastError: null,
      lastFetchedAt: new Date(),
    });
    return { ...serializeFeed(feed), refreshed: cached.length };
  } catch (err: any) {
    await feed.update({
      lastStatus: 'error',
      lastError: String(err?.message || err).slice(0, 300),
      // 失败也记下尝试时间：AC-21 要求「失败时有缓存时间」，也便于判断下次重试时机
      lastFetchedAt: new Date(),
    });
    return { ...serializeFeed(feed), error: String(err?.message || err) };
  }
}

export async function refreshAllFeeds(ctx: Ctx) {
  const rows = await CalendarFeed.findAll({ where: { userId: ctx.userId, enabled: true } });
  const out = [];
  for (const row of rows) {
    out.push(await refreshFeed(ctx, row.get('uid') as string));
  }
  return { items: out };
}

export async function findExternalDuplicates(ctx: Ctx) {
  const rows = await CalendarEvent.findAll({
    where: { userId: ctx.userId, externalUid: { [Op.ne]: null }, deletedAt: null },
    limit: 500,
  });
  return rows.length;
}
