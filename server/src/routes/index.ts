import crypto from 'node:crypto';
import express, { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';
import { requireAuth, requireUser } from '../lib/auth';
import { asyncHandler, bool, errorHandler, str } from '../lib/http';
import { ApiError } from '../lib/errors';
import { Ctx, ctxOf, listChanges } from '../services/base';
import { todayInTz } from '../lib/time';
import { weekDates, monthGrid } from '../lib/dates';
import * as authService from '../services/auth';
import * as taskService from '../services/tasks';
import * as projectService from '../services/projects';
import * as noteService from '../services/notes';
import * as inboxService from '../services/inbox';
import * as calendarService from '../services/calendar';
import * as icsService from '../services/ics';
import * as aiService from '../services/ai';
import * as syncService from '../services/sync';
import * as searchService from '../services/search';
import * as ioService from '../services/io';
import * as todayService from '../services/today';
import * as reminderService from '../services/reminders';
import * as resourceService from '../services/resources';
import { Project, PushSubscription, User } from '../db/models';
import { newUid } from '../lib/auth';
import { scheduleReminder } from '../services/reminders';
import { NOTE_TEMPLATES, PROJECT_TEMPLATES } from '../services/templates';

// 上传类型白名单（规格 §10.2：上传有大小与类型限制）。覆盖附件与导入文件：
// 文档、图片、压缩包与导入格式（CSV / ICS / JSON / Markdown）。不在名单内一律拒绝。
const ALLOWED_UPLOAD_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/calendar',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const upload = multer({
  dest: path.join(config.dataDir, 'tmp'),
  limits: { fileSize: config.limits.uploadBytes },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_UPLOAD_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    // 浏览器/工具对纯文本与日历文件的 mimetype 不统一，按扩展名兜底
    const ext = path.extname(file.originalname || '').toLowerCase();
    const extAllowed = ['.md', '.txt', '.csv', '.ics', '.json', '.zip'];
    if (file.mimetype.startsWith('text/') || extAllowed.includes(ext)) {
      cb(null, true);
      return;
    }
    cb(ApiError.validation({ file: `不支持的文件类型：${file.mimetype || ext || '未知'}` }));
  },
});

function ctx(req: express.Request): Ctx {
  if (!req.user) throw ApiError.unauthorized();
  return ctxOf(req.user, req.actor ?? 'user');
}

function coerceCtxAttr(req: express.Request) {
  if (!req.user) throw ApiError.unauthorized();
}

export function buildRouter() {
  const r = Router();

  /* ---------------- 账号 ---------------- */
  r.post(
    '/auth/register',
    asyncHandler(async (req, res) => {
      const result = await authService.register(req.body || {});
      setSession(res, result.token);
      res.status(201).json(result);
    })
  );

  r.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const result = await authService.login(req.body || {});
      setSession(res, result.token);
      res.json(result);
    })
  );

  r.post('/auth/logout', (req, res) => {
    res.clearCookie(config.sessionCookie, { path: '/' });
    res.json({ ok: true });
  });

  r.get(
    '/auth/me',
    requireUser,
    asyncHandler(async (req, res) => {
      const user = await User.findByPk(req.user!.id);
      res.json({ user: authService.serializeUser(user), today: todayInTz(req.user!.timezone) });
    })
  );

  r.patch(
    '/auth/me',
    requireUser,
    asyncHandler(async (req, res) => {
      const user = await authService.updateProfile(ctx(req), req.body || {});
      res.json({ user });
    })
  );

  r.post(
    '/auth/password',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await authService.changePassword(ctx(req), req.body || {}));
    })
  );

  r.get(
    '/auth/summary',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await authService.accountSummary(ctx(req)));
    })
  );

  r.get(
    '/areas',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await authService.listAreas(ctx(req)));
    })
  );

  r.post(
    '/areas',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await authService.createArea(ctx(req), req.body?.name));
    })
  );

  /* ---------------- 今天 ---------------- */
  r.get(
    '/today',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await todayService.getToday(ctx(req), str(req.query.date)));
    })
  );

  /* ---------------- 任务 ---------------- */
  r.get(
    '/tasks',
    requireUser,
    asyncHandler(async (req, res) => {
      const c = ctx(req);
      const result = await taskService.listTasks(c, {
        scope: (str(req.query.scope) as any) || 'all',
        projectUid: str(req.query.projectUid),
        status: str(req.query.status) || 'open',
        dateFilter: str(req.query.dateFilter) as any,
        from: str(req.query.from),
        to: str(req.query.to),
        q: str(req.query.q),
        tag: str(req.query.tag),
        parentUid: str(req.query.parentUid),
        includeDeleted: bool(req.query.includeDeleted),
        includeChecklist: bool(req.query.includeChecklist),
        cursor: str(req.query.cursor),
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        sort: (str(req.query.sort) as any) || 'manual',
      });
      res.json(result);
    })
  );

  r.post(
    '/tasks',
    requireUser,
    asyncHandler(async (req, res) => {
      const result = await taskService.createTask(ctx(req), req.body || {});
      res.status(result.created ? 201 : 200).json(result);
    })
  );

  r.post(
    '/tasks/batch',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await taskService.batchTasks(ctx(req), req.body?.uids ?? [], req.body?.op));
    })
  );

  r.get(
    '/tasks/trash',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await taskService.listTrash(ctx(req)));
    })
  );

  r.get(
    '/tasks/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await taskService.getTask(ctx(req), req.params.uid));
    })
  );

  r.patch(
    '/tasks/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await taskService.updateTask(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.post(
    '/tasks/:uid/:action',
    requireUser,
    asyncHandler(async (req, res) => {
      const allowed = ['complete', 'reopen', 'cancel', 'archive', 'restore', 'delete', 'in_review', 'start', 'wait'];
      if (!allowed.includes(req.params.action)) throw ApiError.notFound('不支持的任务操作');
      res.json(
        await taskService.transitionTask(
          ctx(req),
          req.params.uid,
          req.params.action as any,
          req.body || {}
        )
      );
    })
  );

  /* ---------------- 项目 ---------------- */
  r.get(
    '/projects',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(
        await projectService.listProjects(ctx(req), {
          status: str(req.query.status),
          type: str(req.query.type) as any,
          q: str(req.query.q),
          includeArchived: bool(req.query.includeArchived),
          sort: (str(req.query.sort) as any) || 'updated',
          cursor: str(req.query.cursor),
          limit: req.query.limit ? Number(req.query.limit) : undefined,
          pinnedOnly: bool(req.query.pinnedOnly),
          areaId: req.query.areaId !== undefined && req.query.areaId !== '' ? Number(req.query.areaId) : undefined,
        })
      );
    })
  );

  r.post(
    '/projects',
    requireUser,
    asyncHandler(async (req, res) => {
      const result = await projectService.createProject(ctx(req), req.body || {});
      res.status(result.created ? 201 : 200).json(result);
    })
  );

  r.post(
    '/projects/pin-order',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.reorderPinnedProjects(ctx(req), req.body?.uids ?? []));
    })
  );

  r.get(
    '/projects/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.getProject(ctx(req), req.params.uid));
    })
  );

  r.patch(
    '/projects/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.updateProject(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.post(
    '/projects/:uid/pin',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.setProjectPin(ctx(req), req.params.uid, Boolean(req.body?.pinned), req.body?.order));
    })
  );

  r.post(
    '/projects/:uid/archive',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.archiveProject(ctx(req), req.params.uid, Boolean(req.body?.keepRecurring)));
    })
  );

  r.post(
    '/projects/:uid/unarchive',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.unarchiveProject(ctx(req), req.params.uid));
    })
  );

  r.delete(
    '/projects/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.deleteProject(ctx(req), req.params.uid));
    })
  );

  r.get(
    '/projects/:uid/board',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await projectService.projectBoard(ctx(req), req.params.uid));
    })
  );

  r.get(
    '/projects/:uid/context',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await aiService.projectContext(ctx(req), req.params.uid));
    })
  );

  r.get(
    '/projects/:uid/instruction',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await aiService.buildInstruction(ctx(req), req.params.uid));
    })
  );

  /* ---------------- 资料 ---------------- */
  r.get(
    '/note-templates',
    requireUser,
    asyncHandler(async (_req, res) => {
      res.json({ notes: NOTE_TEMPLATES, projects: PROJECT_TEMPLATES });
    })
  );

  r.get(
    '/notes',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(
        await noteService.listNotes(ctx(req), {
          projectUid: str(req.query.projectUid),
          noteType: str(req.query.noteType),
          q: str(req.query.q),
          limit: req.query.limit ? Number(req.query.limit) : undefined,
        })
      );
    })
  );

  r.post(
    '/notes',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await noteService.createNote(ctx(req), req.body || {}));
    })
  );

  r.get(
    '/notes/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await noteService.getNote(ctx(req), req.params.uid));
    })
  );

  r.patch(
    '/notes/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await noteService.updateNote(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.get(
    '/notes/:uid/revisions',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(
        await noteService.listRevisions(
          ctx(req),
          req.params.uid,
          req.query.limit ? Number(req.query.limit) : 30,
          req.query.before ? Number(req.query.before) : undefined
        )
      );
    })
  );

  r.post(
    '/notes/:uid/restore-revision',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await noteService.restoreRevision(ctx(req), req.params.uid, Number(req.body?.revision)));
    })
  );

  r.delete(
    '/notes/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await noteService.deleteNote(ctx(req), req.params.uid));
    })
  );

  /* ---------------- 灵感 ---------------- */
  r.get(
    '/inbox',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(
        await inboxService.listInbox(ctx(req), {
          status: (str(req.query.status) as any) || 'inbox',
          q: str(req.query.q),
          limit: req.query.limit ? Number(req.query.limit) : undefined,
          cursor: str(req.query.cursor),
        })
      );
    })
  );

  r.post(
    '/inbox',
    requireUser,
    asyncHandler(async (req, res) => {
      const result = await inboxService.createInboxItem(ctx(req), req.body || {});
      res.status(result.created ? 201 : 200).json(result);
    })
  );

  r.get(
    '/inbox/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await inboxService.getInboxItem(ctx(req), req.params.uid));
    })
  );

  r.patch(
    '/inbox/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await inboxService.updateInboxItem(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.delete(
    '/inbox/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await inboxService.deleteInboxItem(ctx(req), req.params.uid));
    })
  );

  r.post(
    '/inbox/:uid/convert',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await inboxService.convertInbox(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.post(
    '/inbox/:uid/unlink',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await inboxService.unlinkInbox(ctx(req), req.params.uid, req.body?.targetType, req.body?.targetUid));
    })
  );

  r.get(
    '/inbox/:uid/targets',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await inboxService.inboxTargets(ctx(req), req.params.uid));
    })
  );

  /* ---------------- 日历 ---------------- */
  r.get(
    '/calendar',
    requireUser,
    asyncHandler(async (req, res) => {
      const c = ctx(req);
      const today = todayInTz(c.tz);
      res.json(
        await calendarService.getCalendarRange(c, {
          from: str(req.query.from) || today,
          to: str(req.query.to) || today,
          projectUid: str(req.query.projectUid),
          includeExternal: bool(req.query.includeExternal),
          showCompleted: bool(req.query.showCompleted),
        })
      );
    })
  );

  r.get(
    '/calendar/grid',
    requireUser,
    asyncHandler(async (req, res) => {
      const c = ctx(req);
      const date = str(req.query.date) || todayInTz(c.tz);
      const view = (str(req.query.view) as 'month' | 'week' | 'day') || 'month';
      const days = view === 'month' ? monthGrid(date, c.weekStart) : view === 'week' ? weekDates(date, c.weekStart) : [date];
      res.json({ date, view, days, weekStart: c.weekStart });
    })
  );

  r.post(
    '/calendar/events',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await calendarService.createEvent(ctx(req), req.body || {}));
    })
  );

  r.get(
    '/calendar/events/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await calendarService.getEvent(ctx(req), req.params.uid));
    })
  );

  r.patch(
    '/calendar/events/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await calendarService.updateEvent(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.delete(
    '/calendar/events/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await calendarService.deleteEvent(ctx(req), req.params.uid, str(req.query.occurrenceDate)));
    })
  );

  r.post(
    '/calendar/import',
    requireUser,
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const text = req.file ? fs.readFileSync(req.file.path, 'utf8') : String(req.body?.content || '');
      if (req.file) fs.unlinkSync(req.file.path);
      res.json(await icsService.importIcs(ctx(req), text, { projectUid: str(req.body?.projectUid), sourceLabel: 'upload' }));
    })
  );

  r.get(
    '/calendar/feeds',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await icsService.listFeeds(ctx(req)));
    })
  );

  r.post(
    '/calendar/feeds',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await icsService.createFeed(ctx(req), req.body || {}));
    })
  );

  r.patch(
    '/calendar/feeds/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await icsService.updateFeed(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.delete(
    '/calendar/feeds/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await icsService.deleteFeed(ctx(req), req.params.uid));
    })
  );

  r.post(
    '/calendar/feeds/:uid/refresh',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await icsService.refreshFeed(ctx(req), req.params.uid));
    })
  );

  r.get(
    '/calendar/export',
    requireUser,
    asyncHandler(async (req, res) => {
      const c = ctx(req);
      const today = todayInTz(c.tz);
      const ics = await icsService.exportIcs(c, {
        from: str(req.query.from) || today,
        to: str(req.query.to) || today,
        projectUid: str(req.query.projectUid),
      });
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="birdtodo.ics"');
      res.send(ics);
    })
  );

  /* ---------------- AI ---------------- */
  r.post(
    '/ai/drafts',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await aiService.submitDraft(ctx(req), req.body || {});
      res.status(result.deduped ? 200 : 201).json(result);
    })
  );

  r.get(
    '/ai/drafts',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await aiService.listDrafts(ctx(req), str(req.query.projectUid)));
    })
  );

  r.get(
    '/ai/drafts/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await aiService.getDraft(ctx(req), req.params.uid));
    })
  );

  r.post(
    '/ai/drafts/:uid/apply',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await aiService.applyDraft(ctx(req), req.params.uid, req.body || {}));
    })
  );

  r.get(
    '/ai/instruction',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await aiService.buildInstruction(ctx(req), str(req.query.projectUid)));
    })
  );

  r.get(
    '/ai/token',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await aiService.aiTokenStatus(ctx(req)));
    })
  );

  r.post(
    '/ai/token',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await aiService.issueAiToken(ctx(req)));
    })
  );

  r.delete(
    '/ai/token',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await aiService.revokeAiToken(ctx(req)));
    })
  );

  /* ---------------- 同步 ---------------- */
  r.get(
    '/changes',
    requireUser,
    asyncHandler(async (req, res) => {
      const after = Number(str(req.query.after) || 0);
      const limit = Math.min(Number(str(req.query.limit) || 200), 500);
      res.json(await listChanges(req.user!.id, after, limit));
    })
  );

  r.post(
    '/sync/mutations',
    requireAuth,
    asyncHandler(async (req, res) => {
      const mutations = Array.isArray(req.body?.mutations) ? req.body.mutations : [req.body];
      const result = await syncService.applyMutations(ctx(req), mutations);
      res.json(result);
    })
  );

  r.get(
    '/sync/status',
    requireUser,
    asyncHandler(async (req, res) => {
      const c = ctx(req);
      const reminders = await reminderService.schedulerStats(c);
      res.json({ reminders, serverTime: new Date().toISOString(), timezone: c.tz });
    })
  );

  /* ---------------- 搜索 ---------------- */
  r.get(
    '/search',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(
        await searchService.search(ctx(req), {
          q: str(req.query.q) || '',
          type: (str(req.query.type) as any) || 'all',
          projectUid: str(req.query.projectUid),
          includeArchived: bool(req.query.includeArchived),
          tag: str(req.query.tag),
          limit: req.query.limit ? Number(req.query.limit) : undefined,
          cursor: str(req.query.cursor),
        })
      );
    })
  );

  /* ---------------- 导入导出 ---------------- */
  r.post(
    '/imports',
    requireUser,
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const kind = str(req.body?.kind) as any;
      if (!['tasks_csv', 'notes_md', 'workspace_json', 'events_ics'].includes(kind)) {
        throw ApiError.validation({ kind: '不支持的导入类型' });
      }
      let content = String(req.body?.content || '');
      let filename = str(req.body?.filename) || 'inline';
      if (req.file) {
        content = fs.readFileSync(req.file.path, 'utf8');
        filename = req.file.originalname;
        fs.unlinkSync(req.file.path);
      }
      if (!content) throw ApiError.validation({ content: '缺少导入内容' });
      res.status(201).json(
        await ioService.previewImport(ctx(req), {
          kind,
          content,
          targetProjectUid: str(req.body?.projectUid),
          filename,
        })
      );
    })
  );

  r.get(
    '/imports/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await ioService.getImportJob(ctx(req), req.params.uid));
    })
  );

  r.post(
    '/imports/:uid/apply',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await ioService.applyImport(ctx(req), req.params.uid));
    })
  );

  r.post(
    '/exports',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await ioService.createExportJob(ctx(req), req.body || {}));
    })
  );

  r.get(
    '/exports/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await ioService.getExportJob(ctx(req), req.params.uid));
    })
  );

  r.get(
    '/exports/:uid/download',
    requireUser,
    asyncHandler(async (req, res) => {
      const { filePath, filename } = await ioService.exportFilePath(ctx(req), req.params.uid);
      res.download(filePath, filename);
    })
  );

  r.get(
    '/backup/status',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await ioService.backupStatus(ctx(req)));
    })
  );

  /* ---------------- 提醒与推送 ---------------- */
  r.get(
    '/reminders',
    requireUser,
    asyncHandler(async (req, res) => {
      const filter = (str(req.query.filter) as any) || 'upcoming';
      res.json({ items: await reminderService.listReminders(ctx(req), filter) });
    })
  );

  r.get('/push/key', (_req, res) => {
    res.json({ publicKey: config.push.publicKey || null });
  });

  r.post(
    '/push/subscribe',
    requireUser,
    asyncHandler(async (req, res) => {
      const { endpoint, keys, deviceLabel } = req.body || {};
      if (!endpoint || !keys) throw ApiError.validation({ endpoint: '缺少推送订阅信息' });
      const c = ctx(req);
      const [sub, created] = await PushSubscription.findOrCreate({
        where: { userId: c.userId, endpoint },
        defaults: {
          uid: newUid(),
          userId: c.userId,
          endpoint,
          keys,
          deviceLabel: deviceLabel || req.headers['user-agent'] || 'device',
          lastSeenAt: new Date(),
        },
      });
      if (!created) await sub.update({ keys, lastSeenAt: new Date(), deviceLabel: deviceLabel || sub.get('deviceLabel') });
      await reminderService.backfillSubscription(c, sub.get('uid') as string);
      res.status(created ? 201 : 200).json({ uid: sub.get('uid'), created });
    })
  );

  r.post(
    '/push/unsubscribe',
    requireUser,
    asyncHandler(async (req, res) => {
      const { endpoint } = req.body || {};
      if (!endpoint) throw ApiError.validation({ endpoint: '缺少订阅地址' });
      await PushSubscription.destroy({ where: { userId: ctx(req).userId, endpoint } });
      res.json({ removed: true });
    })
  );

  r.get(
    '/push/subscriptions',
    requireUser,
    asyncHandler(async (req, res) => {
      const rows = await PushSubscription.findAll({ where: { userId: ctx(req).userId } });
      res.json({
        items: rows.map((s) => ({
          uid: s.get('uid'),
          endpoint: s.get('endpoint'),
          deviceLabel: s.get('deviceLabel'),
          lastSeenAt: s.get('lastSeenAt'),
        })),
      });
    })
  );

  /* ---------------- 附件 ---------------- */
  r.post(
    '/resources/link',
    requireUser,
    asyncHandler(async (req, res) => {
      res.status(201).json(await resourceService.addLinkResource(ctx(req), req.body || {}));
    })
  );

  r.post(
    '/resources/upload',
    requireUser,
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) throw ApiError.validation({ file: '缺少文件' });
      res.status(201).json(
        await resourceService.addFileResource(ctx(req), {
          ownerType: String(req.body?.ownerType || 'project'),
          ownerUid: String(req.body?.ownerUid || ''),
          file: req.file,
        })
      );
    })
  );

  r.get(
    '/resources',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await resourceService.listResources(ctx(req), String(req.query.ownerType), String(req.query.ownerUid)));
    })
  );

  r.get(
    '/resources/:uid/download',
    requireUser,
    asyncHandler(async (req, res) => {
      const { filePath, filename, mime } = await resourceService.resolveDownload(ctx(req), req.params.uid);
      res.setHeader('Content-Type', mime);
      res.download(filePath, filename);
    })
  );

  r.delete(
    '/resources/:uid',
    requireUser,
    asyncHandler(async (req, res) => {
      res.json(await resourceService.deleteResource(ctx(req), req.params.uid));
    })
  );

  /* ---------------- 诊断 ---------------- */
  r.get(
    '/status',
    requireUser,
    asyncHandler(async (req, res) => {
      const c = ctx(req);
      const [projects] = [await Project.count({ where: { userId: c.userId } })];
      res.json({
        ok: true,
        time: new Date().toISOString(),
        timezone: c.tz,
        projects,
        pushConfigured: reminderService.pushConfigured(),
        schedulerEnabled: config.scheduler.enabled,
        reminders: await reminderService.schedulerStats(c),
      });
    })
  );

  return r;
}

function setSession(res: express.Response, token: string) {
  res.cookie(config.sessionCookie, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.sessionCookieSecure,
    maxAge: config.sessionTtlDays * 86400000,
    path: '/',
  });
}
