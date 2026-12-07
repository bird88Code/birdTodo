import fs from 'node:fs';
import path from 'node:path';
import { Op } from 'sequelize';
import { ImportJob, ExportJob, InboxItem, Note, NoteRevision, Project, Resource, Task, CalendarEvent, AiDraft, sequelize } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx } from './base';
import { newUid } from '../lib/auth';
import { createTask } from './tasks';
import { createNote } from './notes';
import { createInboxItem } from './inbox';
import { createProject } from './projects';
import { createEvent as createCalendarEvent } from './calendar';
import { importIcs, exportIcs } from './ics';
import { config } from '../config';
import { formatInTz, todayInTz } from '../lib/time';
import { createZip, type ZipEntry } from '../lib/zip';

/** 最小 CSV 解析：支持引号、逗号转义、CRLF */
export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else if (ch === '\r') {
      // skip
    } else {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    records.push(row);
  }
  if (!records.length) return { headers: [], rows: [] };
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).filter((r) => r.some((c) => c.trim() !== '')).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

export function toCsv(rows: Record<string, unknown>[], headers: string[]): string {
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(',')];
  for (const row of rows) lines.push(headers.map((h) => escape(row[h])).join(','));
  return lines.join('\r\n');
}

const FIELD_ALIASES: Record<string, string[]> = {
  name: ['name', 'title', '标题', '任务', '任务名称'],
  note: ['note', 'description', '备注', '描述', '说明'],
  status: ['status', '状态'],
  priority: ['priority', '优先级'],
  due: ['due', 'due_date', '截止', '截止日期'],
  start: ['start', 'start_date', '计划', '计划日期', '排期'],
  project: ['project', 'project_name', '项目', '项目名称'],
  tags: ['tags', '标签'],
  uid: ['uid', 'id'],
};

function pick(row: Record<string, string>, key: string): string | undefined {
  for (const alias of FIELD_ALIASES[key] ?? [key]) {
    if (row[alias] !== undefined && row[alias] !== '') return row[alias];
  }
  return undefined;
}

const STATUS_ACCEPT: Record<string, string> = {
  待做: 'not_started',
  进行中: 'in_progress',
  等待: 'waiting',
  待验收: 'in_review',
  完成: 'done',
  取消: 'cancelled',
  归档: 'archived',
  已排期: 'planned',
  not_started: 'not_started',
  in_progress: 'in_progress',
  waiting: 'waiting',
  in_review: 'in_review',
  done: 'done',
  cancelled: 'cancelled',
  archived: 'archived',
  planned: 'planned',
};

export async function previewImport(
  ctx: Ctx,
  input: { kind: 'tasks_csv' | 'notes_md' | 'workspace_json' | 'events_ics'; content: string; targetProjectUid?: string; filename?: string }
) {
  const preview: any = { kind: input.kind, rows: [], errors: [], headers: [], willImport: 0 };
  const payload: any = { content: input.content, targetProjectUid: input.targetProjectUid, filename: input.filename };

  if (input.kind === 'tasks_csv') {
    const { headers, rows } = parseCsv(input.content);
    preview.headers = headers;
    // 未知列提示（apply 阶段会写进 report.unknownFields，这里让预览就能看见）
    const known = new Set(Object.values(FIELD_ALIASES).flat());
    preview.unknownFields = headers.filter((h) => !known.has(h));
    for (const [index, row] of rows.entries()) {
      const name = pick(row, 'name');
      const line = index + 2;
      const statusRaw = pick(row, 'status');
      const status = statusRaw ? STATUS_ACCEPT[statusRaw] : 'not_started';
      const errors: string[] = [];
      if (!name) errors.push('缺少标题');
      if (statusRaw && !status) errors.push(`未知状态：${statusRaw}`);
      if (errors.length) preview.errors.push({ line, errors });
      preview.rows.push({
        line,
        name: name || '(空)',
        status: status || statusRaw,
        due: pick(row, 'due') || null,
        start: pick(row, 'start') || null,
        project: pick(row, 'project') || null,
        note: (pick(row, 'note') || '').slice(0, 120),
        uid: pick(row, 'uid') || null,
        valid: errors.length === 0,
      });
    }
  } else if (input.kind === 'notes_md') {
    const blocks = input.content.split(/^---\s*$/m).filter((b) => b.trim());
    const source = blocks.length ? blocks : [input.content];
    for (const [index, block] of source.entries()) {
      const lines = block.split('\n');
      const titleLine = lines.find((l) => /^#\s+/.test(l));
      const title = titleLine ? titleLine.replace(/^#\s+/, '').trim() : `导入资料 ${index + 1}`;
      preview.rows.push({
        line: index + 1,
        title,
        chars: block.length,
        valid: block.trim().length > 0,
      });
    }
  } else if (input.kind === 'events_ics') {
    const result = await importIcs(ctx, input.content, { projectUid: input.targetProjectUid });
    preview.rows = result.items;
    preview.errors = result.errors.map((e) => ({ line: 0, errors: [e] }));
    preview.willImport = result.created;
    payload.preparsed = result;
  } else {
    let parsed: any;
    try {
      parsed = JSON.parse(input.content);
    } catch (err: any) {
      throw ApiError.validation({ content: `JSON 解析失败：${err?.message}` });
    }
    // 接受改名前及更早版本写出的备份。
    const allowed = ['birdtodo', 'workbench', 'workspace'];
    if (parsed?.app && !allowed.includes(parsed.app)) throw ApiError.validation({ content: '请选择玄鸟待办的备份文件' });
    const counts = {
      projects: (parsed.projects ?? []).length,
      tasks: (parsed.tasks ?? []).length,
      notes: (parsed.notes ?? []).length,
      inbox: (parsed.inbox ?? []).length,
      events: (parsed.events ?? []).length,
      drafts: (parsed.drafts ?? []).length,
    };
    preview.rows = Object.entries(counts).map(([k, v]) => ({ line: 0, item: k, count: v, valid: true }));
    preview.willImport = Object.values(counts).reduce((a, b) => a + b, 0);
    // 覆盖预检：按 legacyId（导入源 uid）与现有记录比对，预判会新建多少、跳过多少。
    // apply 阶段对已存在的 legacyId 只跳过不更新，所以预览值与实际写入一致。
    // 例外：日历事件按原 uid 恢复，用 uid 比对。drafts 不参与恢复，不计入。
    const overlapChecks: { key: string; model: any; uids: string[] }[] = [
      { key: 'projects', model: Project, uids: (parsed.projects ?? []).map((p: any) => String(p.uid ?? '')) },
      { key: 'tasks', model: Task, uids: (parsed.tasks ?? []).map((t: any) => String(t.uid ?? '')) },
      { key: 'notes', model: Note, uids: (parsed.notes ?? []).map((n: any) => String(n.uid ?? '')) },
      { key: 'inbox', model: InboxItem, uids: (parsed.inbox ?? []).map((i: any) => String(i.uid ?? '')) },
    ];
    let willCreate = 0;
    let willSkip = 0;
    const overlap: Record<string, { create: number; skip: number }> = {};
    for (const { key, model, uids } of overlapChecks) {
      const ids = Array.from(new Set(uids.filter(Boolean)));
      const existingRows = ids.length
        ? await model.findAll({ where: { userId: ctx.userId, legacyId: { [Op.in]: ids } }, attributes: ['legacyId'] })
        : [];
      const existing = new Set(existingRows.map((r: any) => r.get('legacyId') as string));
      const create = ids.filter((id) => !existing.has(id)).length;
      const skip = ids.length - create;
      overlap[key] = { create, skip };
      willCreate += create;
      willSkip += skip;
    }
    const eventUids: string[] = Array.from(
      new Set((parsed.events ?? []).map((e: any) => String(e?.uid ?? '')).filter(Boolean))
    );
    const existingEventUids = new Set<string>(
      eventUids.length
        ? (
            await CalendarEvent.findAll({ where: { userId: ctx.userId, legacyId: { [Op.in]: eventUids } }, attributes: ['legacyId'] })
          ).map((r: any) => r.get('legacyId') as string)
        : []
    );
    const eventCreate = eventUids.filter((id) => !existingEventUids.has(id)).length;
    overlap.events = { create: eventCreate, skip: eventUids.length - eventCreate };
    willCreate += eventCreate;
    willSkip += eventUids.length - eventCreate;
    preview.willCreate = willCreate;
    preview.willSkip = willSkip;
    preview.overlap = overlap;
    // 可导入数只计 apply 真正会写的五类；drafts 是瞬时提案，不参与恢复
    preview.willImport = counts.projects + counts.tasks + counts.notes + counts.inbox + counts.events;
    payload.parsed = parsed;
  }

  preview.willImport = input.kind === 'events_ics' ? preview.willImport : preview.rows.filter((r: any) => r.valid).length;

  const job = await ImportJob.create({
    uid: newUid(),
    userId: ctx.userId,
    kind: input.kind,
    status: 'previewed',
    targetProjectUid: input.targetProjectUid ?? null,
    payload,
    preview,
  });
  return { jobUid: job.get('uid') as string, preview };
}

export async function applyImport(ctx: Ctx, jobUid: string) {
  const job = await ImportJob.findOne({ where: { uid: jobUid, userId: ctx.userId } });
  if (!job) throw ApiError.notFound('导入任务不存在');
  if (job.get('status') === 'applied') {
    return { job: job.get('uid'), alreadyApplied: true, report: job.get('report') as any };
  }

  const payload = job.get('payload') as any;
  const kind = job.get('kind') as string;
  const report: any = { created: 0, skipped: 0, errors: [] as string[], unknownFields: [] as string[] };

  if (kind === 'events_ics') {
    const result = await importIcs(ctx, payload.content, { projectUid: payload.targetProjectUid });
    report.created = result.created;
    report.skipped = result.skipped;
    report.errors = result.errors;
  } else if (kind === 'tasks_csv') {
    const { rows } = parseCsv(payload.content);
    let projectIdCache: Record<string, string> = {};
    if (payload.targetProjectUid) {
      const p = await Project.findOne({ where: { uid: payload.targetProjectUid, userId: ctx.userId } });
      if (p) projectIdCache[(p.get('name') as string)] = p.get('uid') as string;
    }
    for (const [index, row] of rows.entries()) {
      const name = pick(row, 'name');
      if (!name) {
        report.errors.push(`第 ${index + 2} 行缺少标题`);
        continue;
      }
      const legacyId = pick(row, 'uid') || `${payload.filename || 'csv'}#${index + 2}#${name}`;
      const dup = await Task.findOne({ where: { userId: ctx.userId, legacyId } });
      if (dup) {
        report.skipped += 1;
        continue;
      }
      let projectUid = payload.targetProjectUid ?? null;
      const projectName = pick(row, 'project');
      if (!projectUid && projectName) {
        if (projectIdCache[projectName]) projectUid = projectIdCache[projectName];
        else {
          const existing = await Project.findOne({ where: { userId: ctx.userId, name: projectName } });
          if (existing) {
            projectUid = existing.get('uid') as string;
            projectIdCache[projectName] = projectUid;
          }
        }
      }
      const statusRaw = pick(row, 'status');
      const status = statusRaw ? STATUS_ACCEPT[statusRaw] ?? 'not_started' : 'not_started';
      try {
        await createTask(ctx, {
          name,
          note: pick(row, 'note') ?? null,
          status,
          priority: pick(row, 'priority') === '高' ? 'high' : pick(row, 'priority') === '低' ? 'low' : 'medium',
          due: pick(row, 'due') ?? null,
          start: pick(row, 'start') ?? null,
          projectUid,
          tags: pick(row, 'tags') ? String(pick(row, 'tags')).split(/[,;，；]/).map((s) => s.trim()).filter(Boolean) : [],
          legacyId,
        });
        report.created += 1;
      } catch (err: any) {
        report.errors.push(`${name}: ${err?.message || '导入失败'}`);
      }
    }
    const known = new Set(Object.values(FIELD_ALIASES).flat());
    const { headers } = parseCsv(payload.content);
    report.unknownFields = headers.filter((h) => !known.has(h));
  } else if (kind === 'notes_md') {
    const blocks = payload.content.split(/^---\s*$/m).filter((b: string) => b.trim());
    const source = blocks.length ? blocks : [payload.content];
    for (const [index, block] of source.entries()) {
      const titleLine = block.split('\n').find((l: string) => /^#\s+/.test(l));
      const title = titleLine ? titleLine.replace(/^#\s+/, '').trim() : `导入资料 ${index + 1}`;
      const legacyId = `${payload.filename || 'md'}#${index + 1}`;
      const dup = await Note.findOne({ where: { userId: ctx.userId, legacyId } });
      if (dup) {
        report.skipped += 1;
        continue;
      }
      await createNote(ctx, {
        projectUid: payload.targetProjectUid ?? null,
        title,
        bodyMarkdown: block,
        noteType: 'note',
        legacyId,
      });
      report.created += 1;
    }
  } else if (kind === 'workspace_json') {
    const parsed = payload.parsed;
    const projectMap = new Map<string, string>();
    for (const p of parsed.projects ?? []) {
      const dup = await Project.findOne({ where: { userId: ctx.userId, legacyId: p.uid } });
      if (dup) {
        projectMap.set(p.uid, dup.get('uid') as string);
        report.skipped += 1;
        continue;
      }
      const created = await createProject(ctx, {
        name: p.name || '导入项目',
        description: p.description || '',
        type: p.type === 'ongoing' ? 'ongoing' : 'delivery',
        status: p.status || 'not_started',
        legacyId: p.uid,
      });
      projectMap.set(p.uid, created.project.uid);
      report.created += 1;
    }
    for (const t of parsed.tasks ?? []) {
      const dup = await Task.findOne({ where: { userId: ctx.userId, legacyId: t.uid } });
      if (dup) {
        report.skipped += 1;
        continue;
      }
      await createTask(ctx, {
        name: t.name || '导入任务',
        note: t.note ?? null,
        status: t.status || 'not_started',
        priority: t.priority || 'medium',
        due: t.dueDate ?? null,
        start: t.startDate ?? null,
        projectUid: t.projectUid ? projectMap.get(t.projectUid) ?? null : null,
        tags: t.tags ?? [],
        legacyId: t.uid,
      });
      report.created += 1;
    }
    for (const n of parsed.notes ?? []) {
      const dup = await Note.findOne({ where: { userId: ctx.userId, legacyId: n.uid } });
      if (dup) {
        report.skipped += 1;
        continue;
      }
      await createNote(ctx, {
        projectUid: n.projectUid ? projectMap.get(n.projectUid) ?? null : null,
        title: n.title || '导入资料',
        bodyMarkdown: n.bodyMarkdown || '',
        noteType: n.noteType || 'note',
        legacyId: n.uid,
      });
      report.created += 1;
    }
    for (const i of parsed.inbox ?? []) {
      const dup = await InboxItem.findOne({ where: { userId: ctx.userId, legacyId: i.uid } });
      if (dup) {
        report.skipped += 1;
        continue;
      }
      await createInboxItem(ctx, {
        content: i.content || '',
        title: i.title || null,
        link: i.link || null,
        tags: i.tags ?? [],
        legacyId: i.uid,
      });
      report.created += 1;
    }
    // 日历事件：与其他实体一致的恢复语义——新 uid + legacyId 追溯源 uid（calendar_events.uid 全局唯一，不能跨账号复用）。
    // 时间在事件原时区下拆成 {date,time} 再按恢复账号时区落库——保留「本地几点」语义。
    // AI 草稿（drafts）是瞬时提案，不恢复。
    for (const ev of parsed.events ?? []) {
      if (!ev?.uid || !ev.startAt) {
        report.skipped += 1;
        continue;
      }
      const dup = await CalendarEvent.findOne({ where: { userId: ctx.userId, legacyId: String(ev.uid) } });
      if (dup) {
        report.skipped += 1;
        continue;
      }
      const tz = ev.timezone || ctx.tz;
      const toInput = (v: unknown) => {
        if (!v) return null;
        const d = new Date(String(v));
        if (Number.isNaN(d.getTime())) return null;
        const date = formatInTz(d, tz, 'YYYY-MM-DD');
        return ev.allDay ? { date } : { date, time: formatInTz(d, tz, 'HH:mm') };
      };
      await createCalendarEvent(ctx, {
        legacyId: String(ev.uid),
        title: ev.title || '导入日程',
        description: ev.description ?? null,
        location: ev.location ?? null,
        allDay: Boolean(ev.allDay),
        start: toInput(ev.startAt)!,
        end: ev.endAt ? toInput(ev.endAt) ?? undefined : undefined,
        projectUid: ev.projectUid ? projectMap.get(ev.projectUid) ?? null : null,
        recurrence:
          ev.recurrenceType && ev.recurrenceType !== 'none'
            ? {
                type: ev.recurrenceType,
                interval: ev.recurrenceInterval ?? 1,
                weekdays: ev.recurrenceWeekdays ?? undefined,
                monthDay: ev.recurrenceMonthDay ?? undefined,
                endDate: ev.recurrenceEndDate ?? undefined,
              }
            : undefined,
        reminderOffset: ev.reminderOffset ?? null,
        source: ev.source === 'ics' ? 'ics' : 'local',
      });
      report.created += 1;
    }
  }

  const updated = await job.update({ status: 'applied', report, appliedAt: new Date() });
  return { job: updated.get('uid'), report, appliedAt: new Date().toISOString() };
}

export async function getImportJob(ctx: Ctx, uid: string) {
  const job = await ImportJob.findOne({ where: { uid, userId: ctx.userId } });
  if (!job) throw ApiError.notFound('导入任务不存在');
  return {
    uid: job.get('uid'),
    kind: job.get('kind'),
    status: job.get('status'),
    preview: job.get('preview'),
    report: job.get('report'),
    appliedAt: job.get('appliedAt'),
  };
}

/** 全量快照（备份基础） */
export async function exportWorkspace(ctx: Ctx) {
  const [projects, tasks, notes, revisions, inbox, events, drafts] = await Promise.all([
    Project.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
    Task.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
    Note.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
    NoteRevision.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
    InboxItem.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
    CalendarEvent.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
    AiDraft.findAll({ where: { userId: ctx.userId }, order: [['id', 'ASC']] }),
  ]);
  return {
    app: 'birdtodo',
    version: 1,
    exportedAt: new Date().toISOString(),
    timezone: ctx.tz,
    counts: {
      projects: projects.length,
      tasks: tasks.length,
      notes: notes.length,
      revisions: revisions.length,
      inbox: inbox.length,
      events: events.length,
      drafts: drafts.length,
    },
    projects: projects.map((p) => ({
      uid: p.get('uid'),
      name: p.get('name'),
      description: p.get('description'),
      status: p.get('status'),
      type: p.get('isMaintenance') ? 'ongoing' : 'delivery',
      nextStepText: p.get('nextStepText'),
      archivedAt: p.get('archivedAt'),
    })),
    tasks: tasks.map((t) => ({
      uid: t.get('uid'),
      name: t.get('name'),
      note: t.get('note'),
      status: (t.get('status') as number) === 7 ? 'in_review' : ['not_started', 'in_progress', 'done', 'archived', 'waiting', 'cancelled', 'planned'][t.get('status') as number],
      statusCode: t.get('status'),
      priority: t.get('priority'),
      tags: t.get('tags'),
      projectUid: projects.find((p) => p.get('id') === t.get('projectId'))?.get('uid') ?? null,
      startDate: t.get('startDate') ? formatInTz(t.get('startDate') as Date, ctx.tz) : null,
      dueDate: t.get('dueDate') ? formatInTz(t.get('dueDate') as Date, ctx.tz) : null,
      startHasTime: t.get('startHasTime'),
      dueHasTime: t.get('dueHasTime'),
      recurrenceType: t.get('recurrenceType'),
      recurrenceInterval: t.get('recurrenceInterval'),
      completedAt: t.get('completedAt'),
      deletedAt: t.get('deletedAt'),
    })),
    notes: notes.map((n) => ({
      uid: n.get('uid'),
      title: n.get('title'),
      bodyMarkdown: n.get('bodyMarkdown'),
      noteType: n.get('noteType'),
      groupName: n.get('groupName'),
      projectUid: projects.find((p) => p.get('id') === n.get('projectId'))?.get('uid') ?? null,
      revision: n.get('revision'),
    })),
    revisions: revisions.map((r) => ({
      noteUid: r.get('noteUid'),
      revision: r.get('revision'),
      title: r.get('title'),
      bodyMarkdown: r.get('bodyMarkdown'),
      source: r.get('source'),
      createdAt: r.get('created_at'),
    })),
    inbox: inbox.map((i) => ({
      uid: i.get('uid'),
      title: i.get('title'),
      content: i.get('content'),
      link: i.get('link'),
      tags: i.get('tags'),
      status: i.get('status'),
      convertedType: i.get('convertedType'),
      convertedUid: i.get('convertedUid'),
    })),
    events: events.map((e) => {
      const tz = (e.get('timezone') as string) || ctx.tz;
      return {
        uid: e.get('uid'),
        title: e.get('title'),
        description: e.get('description'),
        startAt: e.get('startAt'),
        endAt: e.get('endAt'),
        allDay: e.get('allDay'),
        location: e.get('location'),
        source: e.get('source'),
        projectUid: projects.find((p) => p.get('id') === e.get('projectId'))?.get('uid') ?? null,
        recurrenceType: e.get('recurrenceType'),
        recurrenceInterval: e.get('recurrenceInterval'),
        recurrenceEndDate: e.get('recurrenceEndDate') ? formatInTz(e.get('recurrenceEndDate') as Date, tz, 'YYYY-MM-DD') : null,
        recurrenceWeekdays: e.get('recurrenceWeekdays') ? JSON.parse(e.get('recurrenceWeekdays') as string) : null,
        recurrenceMonthDay: e.get('recurrenceMonthDay'),
        reminderOffset: e.get('reminderOffset'),
        timezone: tz,
      };
    }),
    drafts: drafts.map((d) => ({
      uid: d.get('uid'),
      kind: d.get('kind'),
      status: d.get('status'),
      projectUid: d.get('projectUid'),
      proposals: d.get('proposals'),
      appliedAt: d.get('appliedAt'),
    })),
  };
}

export async function createExportJob(
  ctx: Ctx,
  input: { kind: 'workspace_json' | 'workspace_zip' | 'tasks_csv' | 'project_markdown' | 'calendar_ics'; projectUid?: string; from?: string; to?: string }
) {
  const job = await ExportJob.create({
    uid: newUid(),
    userId: ctx.userId,
    kind: input.kind,
    params: { projectUid: input.projectUid, from: input.from, to: input.to },
    status: 'running',
  });

  try {
    let content: string | Buffer = '';
    let filename = '';
    let attachments: { attached: number; missing: number } | null = null;
    if (input.kind === 'workspace_zip') {
      // 完整备份 ZIP：备份 JSON + 当前账号的全部文件附件（按 ownerType/ownerUid 归档）
      const backup = JSON.stringify(await exportWorkspace(ctx), null, 2);
      const entries: ZipEntry[] = [{ name: 'birdtodo-backup.json', data: Buffer.from(backup, 'utf8'), mtime: new Date() }];
      const files = await Resource.findAll({
        where: { userId: ctx.userId, kind: 'file', storedName: { [Op.ne]: null } },
        order: [['id', 'ASC']],
      });
      let attached = 0;
      let missing = 0;
      const usedNames = new Set<string>();
      for (const r of files) {
        const filePath = path.join(config.uploadsDir, r.get('storedName') as string);
        if (!fs.existsSync(filePath)) {
          missing += 1;
          continue;
        }
        const ownerType = r.get('ownerType') as string;
        const ownerUid = r.get('ownerUid') as string;
        const base = String(r.get('filename') || 'attachment').replace(/[\\/:*?"<>|]/g, '_');
        let name = `attachments/${ownerType}/${ownerUid}/${base}`;
        let seq = 2;
        while (usedNames.has(name)) name = `attachments/${ownerType}/${ownerUid}/${base}.${seq++}`;
        usedNames.add(name);
        entries.push({ name, data: fs.readFileSync(filePath), mtime: fs.statSync(filePath).mtime });
        attached += 1;
      }
      content = createZip(entries);
      filename = `birdtodo-backup-${todayInTz(ctx.tz)}.zip`;
      attachments = { attached, missing };
    } else if (input.kind === 'workspace_json') {
      content = JSON.stringify(await exportWorkspace(ctx), null, 2);
      filename = `birdtodo-backup-${todayInTz(ctx.tz)}.json`;
    } else if (input.kind === 'tasks_csv') {
      const tasks = await Task.findAll({ where: { userId: ctx.userId, deletedAt: null }, order: [['id', 'ASC']] });
      const projects = await Project.findAll({ where: { userId: ctx.userId } });
      const rows = tasks.map((t) => ({
        uid: t.get('uid'),
        name: t.get('name'),
        status: (t.get('status') as number) === 7 ? '待验收' : ['待做', '进行中', '完成', '归档', '等待', '取消', '已排期'][t.get('status') as number],
        priority: ['低', '中', '高'][t.get('priority') as number],
        start: t.get('startDate') ? formatInTz(t.get('startDate') as Date, ctx.tz) : '',
        due: t.get('dueDate') ? formatInTz(t.get('dueDate') as Date, ctx.tz) : '',
        project: projects.find((p) => p.get('id') === t.get('projectId'))?.get('name') ?? '',
        tags: ((t.get('tags') as string[]) || []).join(';'),
        note: t.get('note') ?? '',
      }));
      content = toCsv(rows, ['uid', 'name', 'status', 'priority', 'start', 'due', 'project', 'tags', 'note']);
      filename = `tasks-${todayInTz(ctx.tz)}.csv`;
    } else if (input.kind === 'project_markdown') {
      if (!input.projectUid) throw ApiError.validation({ projectUid: '需要指定项目' });
      content = await projectMarkdown(ctx, input.projectUid);
      filename = `project-${input.projectUid}.md`;
    } else {
      const from = input.from || formatInTz(new Date(Date.now() - 30 * 86400000), ctx.tz);
      const to = input.to || formatInTz(new Date(Date.now() + 30 * 86400000), ctx.tz);
      content = await exportIcs(ctx, { from, to, projectUid: input.projectUid });
      filename = `calendar-${from}_${to}.ics`;
    }

    const filePath = path.join(config.exportsDir, `${job.get('uid')}-${filename}`);
    fs.writeFileSync(filePath, content);
    await job.update({
      status: 'done',
      filePath,
      filename,
      completedAt: new Date(),
      ...(attachments ? { params: { ...(job.get('params') as object), attachments } } : {}),
    });
    return { uid: job.get('uid'), status: 'done', filename, size: Buffer.byteLength(content) };
  } catch (err: any) {
    await job.update({ status: 'failed', error: String(err?.message || err) });
    throw err;
  }
}

export async function projectMarkdown(ctx: Ctx, projectUid: string) {
  const project = await Project.findOne({ where: { uid: projectUid, userId: ctx.userId } });
  if (!project) throw ApiError.notFound('项目不存在');
  const id = project.get('id') as number;
  const notes = await Note.findAll({ where: { projectId: id, userId: ctx.userId, deletedAt: null }, order: [['groupOrder', 'ASC']] });
  const tasks = await Task.findAll({ where: { projectId: id, userId: ctx.userId, deletedAt: null }, order: [['sortOrder', 'ASC']] });
  const lines: string[] = [];
  lines.push(`# ${project.get('name')}`);
  lines.push('');
  lines.push(`- 状态：${project.get('status')}`);
  lines.push(`- 类型：${project.get('isMaintenance') ? '长期维护事项' : '有明确交付的项目'}`);
  lines.push(`- UID：${project.get('uid')}`);
  lines.push('');
  if (project.get('description')) {
    lines.push('## 简介');
    lines.push(String(project.get('description')));
    lines.push('');
  }
  lines.push('## 待办');
  for (const t of tasks) {
    const status = (t.get('status') as number) === 7 ? '待验收' : ['待做', '进行中', '完成', '归档', '等待', '取消', '已排期'][t.get('status') as number];
    lines.push(`- [${t.get('status') === 2 ? 'x' : ' '}] ${t.get('name')} （${status}${t.get('dueDate') ? `，截止 ${formatInTz(t.get('dueDate') as Date, ctx.tz)}` : ''}）`);
  }
  lines.push('');
  for (const note of notes) {
    lines.push(`## ${note.get('title')}`);
    lines.push('');
    lines.push(String(note.get('bodyMarkdown') || ''));
    lines.push('');
    lines.push(`<!-- note uid: ${note.get('uid')} revision: ${note.get('revision')} -->`);
    lines.push('');
  }
  lines.push('## 附件与来源');
  const { Resource } = await import('../db/models');
  const resources = await Resource.findAll({ where: { userId: ctx.userId, ownerUid: projectUid } });
  if (!resources.length) lines.push('- 暂无附件');
  for (const r of resources) {
    lines.push(`- ${r.get('filename') || r.get('url')} (${r.get('kind')})`);
  }
  return lines.join('\n');
}

export async function getExportJob(ctx: Ctx, uid: string) {
  const job = await ExportJob.findOne({ where: { uid, userId: ctx.userId } });
  if (!job) throw ApiError.notFound('导出任务不存在');
  return {
    uid: job.get('uid'),
    kind: job.get('kind'),
    status: job.get('status'),
    filename: job.get('filename'),
    error: job.get('error'),
    createdAt: job.get('created_at'),
    completedAt: job.get('completedAt'),
  };
}

export async function exportFilePath(ctx: Ctx, uid: string) {
  const job = await ExportJob.findOne({ where: { uid, userId: ctx.userId } });
  if (!job) throw ApiError.notFound('导出任务不存在');
  if (job.get('status') !== 'done' || !job.get('filePath')) throw ApiError.conflict('导出尚未完成');
  return { filePath: job.get('filePath') as string, filename: job.get('filename') as string };
}

/** 备份诊断：记录最近一次导出的时间与体量 */
export async function backupStatus(ctx: Ctx) {
  const last = await ExportJob.findOne({
    where: { userId: ctx.userId, kind: 'workspace_json', status: 'done' },
    order: [['completed_at', 'DESC']],
  });
  const [counts] = await sequelize.query(
    `SELECT
      (SELECT count(*) FROM projects WHERE user_id = :userId) AS projects,
      (SELECT count(*) FROM tasks WHERE user_id = :userId) AS tasks,
      (SELECT count(*) FROM notes WHERE user_id = :userId) AS notes,
      (SELECT count(*) FROM inbox_items WHERE user_id = :userId) AS inbox,
      (SELECT count(*) FROM ai_drafts WHERE user_id = :userId) AS drafts`,
    { replacements: { userId: ctx.userId } }
  );
  return {
    lastBackupAt: last ? (last.get('completedAt') as Date).toISOString() : null,
    counts: (counts as any)[0],
    storage: {
      uploads: config.uploadsDir,
      exports: config.exportsDir,
      backups: config.backupsDir,
    },
  };
}
