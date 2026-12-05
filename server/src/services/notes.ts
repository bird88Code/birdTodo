import { Op, Transaction } from 'sequelize';
import { Note, NoteRevision, Project } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { newUid } from '../lib/auth';
import { serializeNote } from '../serializers';
import { NoteTemplate, findNoteTemplate } from './templates';

export interface NoteInput {
  uid?: string;
  title?: string;
  bodyMarkdown?: string;
  noteType?: string;
  groupName?: string | null;
  groupOrder?: number;
  templateKey?: string;
  sourceRefs?: unknown[];
  legacyId?: string;
  /** 首版修订的来源：人工、AI 草稿或恢复 */
  revisionSource?: 'manual' | 'ai_draft' | 'restore';
  /** 来源草稿 uid（AI 应用时记录，便于追溯） */
  draftUid?: string;
}

async function resolveProject(ctx: Ctx, projectUid?: string | null, tx?: Transaction) {
  if (!projectUid) return null;
  const project = await Project.findOne({ where: { uid: projectUid, userId: ctx.userId }, transaction: tx });
  if (!project) throw ApiError.validation({ projectUid: '项目不存在' });
  return project.get('id') as number;
}

export async function createNote(ctx: Ctx, input: NoteInput & { projectUid?: string | null }, tx?: Transaction) {
  const run = async (trx: Transaction) => {
    const uid = input.uid?.trim() || newUid();
    const existing = await Note.findOne({ where: { uid }, transaction: trx });
    if (existing) return existing;

    const template: NoteTemplate | null = input.templateKey ? findNoteTemplate(input.templateKey) : null;
    const title = (input.title ?? template?.title ?? '未命名资料').trim() || '未命名资料';
    const body = input.bodyMarkdown ?? template?.body ?? '';
    const noteType = input.noteType ?? template?.noteType ?? 'note';
    const projectId = await resolveProject(ctx, input.projectUid, trx);

    const note = await Note.create(
      {
        uid,
        userId: ctx.userId,
        projectId,
        title,
        bodyMarkdown: body,
        noteType,
        groupName: input.groupName ?? null,
        groupOrder: input.groupOrder ?? 0,
        currentRevision: 1,
        sourceRefs: input.sourceRefs ?? [],
        templateKey: input.templateKey ?? null,
        revision: 1,
        legacyId: input.legacyId ?? null,
      },
      { transaction: trx }
    );
    await NoteRevision.create(
      {
        noteUid: uid,
        userId: ctx.userId,
        revision: 1,
        title,
        bodyMarkdown: body,
        source: input.revisionSource ?? 'manual',
        draftUid: input.draftUid ?? null,
      },
      { transaction: trx }
    );
    await recordChange(trx, ctx, 'note', uid, 'create', 1, { uid, title, projectId });
    return note;
  };

  const note = tx ? await run(tx) : await withTransaction(run);
  return serializeNote(await attachProjectUid(note, ctx));
}

async function attachProjectUid(note: any, ctx: Ctx) {
  const projectId = note.get('projectId') as number | null;
  let projectUid: string | null = null;
  if (projectId) {
    const p = await Project.findOne({ where: { id: projectId, userId: ctx.userId } });
    projectUid = (p?.get('uid') as string) ?? null;
  }
  const plain = { ...note.get({ plain: true }), projectUid };
  return {
    get: (key: string) => (plain as any)[key],
  } as any;
}

export interface NoteUpdateInput extends NoteInput {
  projectUid?: string | null;
  baseRevision?: number;
  revisionSource?: 'manual' | 'ai_draft' | 'restore';
  draftUid?: string;
  mergeWindowMs?: number;
  /** 前端自动保存标记：只有自动保存才把短时间内的连续改动合并到同一条修订 */
  autosave?: boolean;
}

export async function updateNote(ctx: Ctx, uid: string, input: NoteUpdateInput) {
  return withTransaction(async (trx) => {
    const note = await Note.findOne({ where: { uid, userId: ctx.userId }, transaction: trx, lock: true });
    if (!note) throw ApiError.notFound('资料不存在');

    const currentRevision = note.get('revision') as number;
    if (typeof input.baseRevision === 'number' && input.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(serializeNote(await attachProjectUid(note, ctx)));
    }

    const payload: any = { revision: currentRevision + 1 };
    if (input.title !== undefined) {
      if (!input.title.trim()) throw ApiError.validation({ title: '标题不能为空' });
      payload.title = input.title.trim();
    }
    if (input.bodyMarkdown !== undefined) payload.bodyMarkdown = input.bodyMarkdown;
    if (input.noteType !== undefined) payload.noteType = input.noteType;
    if (input.groupName !== undefined) payload.groupName = input.groupName;
    if (input.groupOrder !== undefined) payload.groupOrder = input.groupOrder;
    if (input.sourceRefs !== undefined) payload.sourceRefs = input.sourceRefs;
    if (input.projectUid !== undefined) payload.projectId = await resolveProject(ctx, input.projectUid, trx);

    const contentChanged = payload.bodyMarkdown !== undefined || payload.title !== undefined;
    if (contentChanged) {
      const nextRevision = note.get('currentRevision') as number;
      const source = input.revisionSource ?? 'manual';
      const last = await NoteRevision.findOne({
        where: { noteUid: uid },
        order: [['revision', 'DESC']],
        transaction: trx,
      });
      const windowMs = input.mergeWindowMs ?? 90_000;
      const mergeable =
        input.autosave === true &&
        last &&
        source === 'manual' &&
        (last.get('source') as string) === 'manual' &&
        Date.now() - new Date(last.get('created_at') as any).getTime() < windowMs;

      if (mergeable) {
        // 同一次输入的自动保存：合并到最近一条修订，不新增历史
        await last.update(
          {
            title: payload.title ?? (note.get('title') as string),
            bodyMarkdown: payload.bodyMarkdown ?? (note.get('bodyMarkdown') as string),
          },
          { transaction: trx }
        );
        payload.currentRevision = last.get('revision') as number;
      } else {
        await NoteRevision.create(
          {
            noteUid: uid,
            userId: ctx.userId,
            revision: nextRevision + 1,
            title: payload.title ?? (note.get('title') as string),
            bodyMarkdown: payload.bodyMarkdown ?? (note.get('bodyMarkdown') as string),
            source,
            draftUid: input.draftUid ?? null,
          },
          { transaction: trx }
        );
        payload.currentRevision = nextRevision + 1;
      }
    }

    await note.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'note', uid, 'update', payload.revision, {
      fields: Object.keys(payload).filter((k) => k !== 'revision'),
      draftUid: input.draftUid ?? null,
    });
    return serializeNote(await attachProjectUid(note, ctx));
  });
}

export async function listNotes(
  ctx: Ctx,
  filter: { projectUid?: string; noteType?: string; q?: string; limit?: number } = {}
) {
  const where: any = { userId: ctx.userId, deletedAt: null };
  if (filter.projectUid) {
    const projectId = await resolveProject(ctx, filter.projectUid);
    where.projectId = projectId;
  }
  if (filter.noteType) where.noteType = filter.noteType;
  if (filter.q) {
    const like = `%${filter.q}%`;
    where[Op.or] = [{ title: { [Op.iLike]: like } }, { bodyMarkdown: { [Op.iLike]: like } }];
  }
  const rows = await Note.findAll({
    where,
    order: [
      ['groupOrder', 'ASC'],
      ['updated_at', 'DESC'],
    ],
    limit: Math.min(filter.limit ?? 200, 200),
  });
  const out = [];
  for (const row of rows) out.push(serializeNote(await attachProjectUid(row, ctx)));
  return { items: out };
}

export async function getNote(ctx: Ctx, uid: string) {
  const note = await Note.findOne({ where: { uid, userId: ctx.userId } });
  if (!note) throw ApiError.notFound('资料不存在');
  return serializeNote(await attachProjectUid(note, ctx));
}

export async function listRevisions(ctx: Ctx, uid: string, limit = 30, before?: number) {
  const note = await Note.findOne({ where: { uid, userId: ctx.userId } });
  if (!note) throw ApiError.notFound('资料不存在');
  const where: any = { noteUid: uid, userId: ctx.userId };
  if (before) where.revision = { [Op.lt]: before };
  const rows = await NoteRevision.findAll({
    where,
    order: [['revision', 'DESC']],
    limit: Math.min(limit, 100),
  });
  return {
    currentRevision: note.get('currentRevision') as number,
    items: rows.map((r) => ({
      revision: r.get('revision') as number,
      title: r.get('title') as string,
      bodyMarkdown: r.get('bodyMarkdown') as string,
      source: r.get('source') as string,
      draftUid: (r.get('draftUid') as string) || null,
      createdAt: (r.get('created_at') as Date).toISOString(),
    })),
  };
}

export async function restoreRevision(ctx: Ctx, uid: string, revision: number) {
  const note = await Note.findOne({ where: { uid, userId: ctx.userId } });
  if (!note) throw ApiError.notFound('资料不存在');
  const target = await NoteRevision.findOne({ where: { noteUid: uid, revision, userId: ctx.userId } });
  if (!target) throw ApiError.notFound('找不到该修订');
  return updateNote(ctx, uid, {
    title: target.get('title') as string,
    bodyMarkdown: target.get('bodyMarkdown') as string,
    revisionSource: 'restore',
  });
}

export async function deleteNote(ctx: Ctx, uid: string) {
  const note = await Note.findOne({ where: { uid, userId: ctx.userId } });
  if (!note) throw ApiError.notFound('资料不存在');
  await withTransaction(async (trx) => {
    await note.update({ deletedAt: new Date(), revision: (note.get('revision') as number) + 1 }, { transaction: trx });
    await recordChange(trx, ctx, 'note', uid, 'delete', (note.get('revision') as number) + 1, {});
  });
  return { uid, deleted: true };
}
