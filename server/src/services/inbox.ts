import { Op, Transaction } from 'sequelize';
import { InboxItem, Note, OriginLink, Project, Task } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { newUid } from '../lib/auth';
import { serializeInbox } from '../serializers';
import { createProject } from './projects';
import { createTask } from './tasks';
import { createNote } from './notes';

export interface InboxInput {
  uid?: string;
  title?: string | null;
  content?: string | null;
  link?: string | null;
  attachments?: unknown[];
  tags?: string[];
  pinned?: boolean;
  status?: 'inbox' | 'archived' | 'converted';
  baseRevision?: number;
  legacyId?: string;
}

function firstLine(text: string) {
  const line = (text || '').split('\n').find((l) => l.trim().length > 0) || '';
  return line.replace(/^#+\s*/, '').trim().slice(0, 80);
}

export async function createInboxItem(ctx: Ctx, input: InboxInput, tx?: Transaction) {
  if (!input.content?.trim() && !input.title?.trim() && !input.link?.trim() && !input.attachments?.length) {
    throw ApiError.validation({ content: '至少写一句话、一个链接或一个附件' });
  }
  const run = async (trx: Transaction) => {
    const uid = input.uid?.trim() || newUid();
    const existing = await InboxItem.findOne({ where: { uid }, transaction: trx });
    if (existing) {
      if ((existing.get('userId') as number) !== ctx.userId) throw ApiError.validation({ uid: '该标识已被占用' });
      return { item: existing, created: false };
    }
    const item = await InboxItem.create(
      {
        uid,
        userId: ctx.userId,
        title: input.title?.trim() || null,
        content: input.content ?? null,
        link: input.link ?? null,
        attachments: input.attachments ?? [],
        tags: input.tags ?? [],
        pinned: Boolean(input.pinned),
        status: 'inbox',
        revision: 1,
        legacyId: input.legacyId ?? null,
      },
      { transaction: trx }
    );
    await recordChange(trx, ctx, 'inbox', uid, 'create', 1, { uid });
    return { item, created: true };
  };
  const result = tx ? await run(tx) : await withTransaction(run);
  return { created: result.created, item: serializeInbox(result.item) };
}

export async function listInbox(
  ctx: Ctx,
  filter: { status?: 'inbox' | 'archived' | 'converted' | 'all'; q?: string; limit?: number; cursor?: string } = {}
) {
  const where: any = { userId: ctx.userId };
  if (filter.status && filter.status !== 'all') where.status = filter.status;
  if (filter.q) {
    const like = `%${filter.q}%`;
    where[Op.or] = [{ content: { [Op.iLike]: like } }, { title: { [Op.iLike]: like } }, { link: { [Op.iLike]: like } }];
  }
  if (filter.cursor) where.id = { [Op.lt]: Number(filter.cursor) };
  const rows = await InboxItem.findAll({
    where,
    order: [
      ['pinned', 'DESC'],
      ['created_at', 'DESC'],
    ],
    limit: Math.min(filter.limit ?? 50, 200) + 1,
  });
  const hasMore = rows.length > (filter.limit ?? 50);
  const sliced = hasMore ? rows.slice(0, filter.limit ?? 50) : rows;

  const items = [];
  for (const row of sliced) {
    const links = await OriginLink.findAll({ where: { sourceType: 'inbox', sourceUid: row.get('uid') as string } });
    items.push(
      serializeInbox(row, {
        // 列表用首行兜底显示，没填标题时客户端也无需自己拼
        displayTitle: (row.get('title') as string) || firstLine((row.get('content') as string) || ''),
        links: links.map((l) => ({ targetType: l.get('targetType'), targetUid: l.get('targetUid') })),
      })
    );
  }
  return { items, nextCursor: hasMore ? String(sliced[sliced.length - 1].get('id')) : null };
}

export async function getInboxItem(ctx: Ctx, uid: string) {
  const row = await InboxItem.findOne({ where: { uid, userId: ctx.userId } });
  if (!row) throw ApiError.notFound('灵感不存在');
  const links = await OriginLink.findAll({ where: { sourceType: 'inbox', sourceUid: uid } });
  return serializeInbox(row, {
    displayTitle: (row.get('title') as string) || firstLine((row.get('content') as string) || ''),
    links: links.map((l) => ({ targetType: l.get('targetType'), targetUid: l.get('targetUid') })),
  });
}

export async function updateInboxItem(ctx: Ctx, uid: string, input: InboxInput) {
  return withTransaction(async (trx) => {
    const row = await InboxItem.findOne({ where: { uid, userId: ctx.userId }, transaction: trx, lock: true });
    if (!row) throw ApiError.notFound('灵感不存在');
    const currentRevision = row.get('revision') as number;
    if (typeof input.baseRevision === 'number' && input.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(serializeInbox(row));
    }
    const payload: any = { revision: currentRevision + 1 };
    if (input.title !== undefined) payload.title = input.title;
    if (input.content !== undefined) payload.content = input.content;
    if (input.link !== undefined) payload.link = input.link;
    if (input.attachments !== undefined) payload.attachments = input.attachments;
    if (input.tags !== undefined) payload.tags = input.tags;
    if (input.pinned !== undefined) payload.pinned = input.pinned;
    if (input.status !== undefined) payload.status = input.status;
    await row.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'inbox', uid, 'update', payload.revision, {
      fields: Object.keys(payload).filter((k) => k !== 'revision'),
    });
    return serializeInbox(row, { displayTitle: (row.get('title') as string) || firstLine((row.get('content') as string) || '') });
  });
}

export async function deleteInboxItem(ctx: Ctx, uid: string) {
  return withTransaction(async (trx) => {
    const row = await InboxItem.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!row) throw ApiError.notFound('灵感不存在');
    await row.destroy({ transaction: trx });
    await recordChange(trx, ctx, 'inbox', uid, 'delete', null, {});
    return { uid, deleted: true };
  });
}

export interface ConvertInput {
  type: 'project' | 'task' | 'project_note';
  title?: string;
  content?: string;
  projectUid?: string | null;
  date?: unknown;
  baseRevision?: number;
  mutationId?: string;
  uid?: string; // 客户端为目标生成的稳定 uid
}

/**
 * 三个转换动作共用同一事务：写入目标 + 来源关联 + 灵感状态。
 * 重复点击（同一灵感 + 同一目标类型）返回上一次结果，不重复创建。
 */
export async function convertInbox(ctx: Ctx, inboxUid: string, input: ConvertInput) {
  return withTransaction(async (trx) => {
    const item = await InboxItem.findOne({ where: { uid: inboxUid, userId: ctx.userId }, transaction: trx, lock: true });
    if (!item) throw ApiError.notFound('灵感不存在');
    const currentRevision = item.get('revision') as number;
    if (typeof input.baseRevision === 'number' && input.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(serializeInbox(item));
    }


    const linkTargetType = input.type === 'task' ? 'task' : input.type === 'project' ? 'project' : 'note';
    const already = await OriginLink.findAll({
      where: { userId: ctx.userId, sourceType: 'inbox', sourceUid: inboxUid, targetType: linkTargetType },
      transaction: trx,
    });
    if (already.length) {
      const targetUid = already[0].get('targetUid') as string;
      return {
        converted: false,
        type: input.type,
        targetUid,
        targetType: linkTargetType,
        inbox: serializeInbox(item),
        note: '该灵感已转换过，返回上一次结果',
      };
    }

    const content = input.content ?? (item.get('content') as string) ?? '';
    const title = (input.title ?? (item.get('title') as string) ?? '').trim() || firstLine(content) || '未命名灵感';
    const link = (item.get('link') as string) || '';
    const attachments = (item.get('attachments') as unknown[]) || [];
    const sourceRef = {
      type: 'inbox',
      targetUid: inboxUid,
      note: firstLine(content),
      link: link || null,
      attachments,
    };

    let targetUid = '';
    let targetType: 'project' | 'task' | 'note' = linkTargetType as any;

    if (input.type === 'project') {
      const res = await createProject(
        ctx,
        {
          uid: input.uid,
          name: title,
          description: content.slice(0, 2000),
          type: 'ongoing',
          templateKey: 'commerce_project',
        },
        trx
      );
      targetUid = res.project.uid;
      targetType = 'project';
      // 原文与附件作为项目资料保留
      await createNote(
        ctx,
        {
          projectUid: targetUid,
          title: `来源灵感：${firstLine(content) || title}`,
          bodyMarkdown: `${content}\n\n${link ? `来源链接：${link}\n` : ''}`,
          noteType: 'note',
          sourceRefs: [sourceRef],
        },
        trx
      );
      await recordChange(trx, ctx, 'project', targetUid, 'update', null, { event: 'created_from_inbox', inboxUid });
    } else if (input.type === 'task') {
      const res = await createTask(
        ctx,
        {
          uid: input.uid,
          name: title,
          note: [content, link].filter(Boolean).join('\n\n'),
          projectUid: input.projectUid ?? null,
          start: input.date ?? null,
          sourceInboxUid: inboxUid,
        },
        trx
      );
      targetUid = res.task.uid as string;
      targetType = 'task';
      await recordChange(trx, ctx, 'task', targetUid, 'update', 1, { event: 'created_from_inbox', inboxUid });
    } else {
      if (!input.projectUid) throw ApiError.validation({ projectUid: '请选择要归入的项目' });
      const project = await Project.findOne({ where: { uid: input.projectUid, userId: ctx.userId }, transaction: trx });
      if (!project) throw ApiError.validation({ projectUid: '项目不存在' });
      const note = await createNote(
        ctx,
        {
          projectUid: input.projectUid,
          title: title,
          bodyMarkdown: `${content}\n\n${link ? `来源链接：${link}\n` : ''}`,
          noteType: 'note',
          sourceRefs: [sourceRef],
        },
        trx
      );
      targetUid = note.uid;
      targetType = 'note';
      await recordChange(trx, ctx, 'note', targetUid, 'create', 1, { event: 'created_from_inbox', inboxUid });
    }

    await OriginLink.create(
      {
        userId: ctx.userId,
        sourceType: 'inbox',
        sourceUid: inboxUid,
        targetType,
        targetUid,
      },
      { transaction: trx }
    );

    await item.update(
      {
        status: 'converted',
        convertedType: targetType,
        convertedUid: targetUid,
        revision: currentRevision + 1,
      },
      { transaction: trx }
    );
    await recordChange(trx, ctx, 'inbox', inboxUid, 'update', currentRevision + 1, {
      event: 'converted',
      targetType,
      targetUid,
    });

    return {
      converted: true,
      type: input.type,
      targetType,
      targetUid,
      inbox: serializeInbox(item),
      note: '已转换，可在源代码处查看',
    };
  });
}

/** 撤销转换：优先解除关联并恢复未整理；目标记录保留 */
export async function unlinkInbox(ctx: Ctx, inboxUid: string, targetType?: string, targetUid?: string) {
  return withTransaction(async (trx) => {
    const item = await InboxItem.findOne({ where: { uid: inboxUid, userId: ctx.userId }, transaction: trx });
    if (!item) throw ApiError.notFound('灵感不存在');
    const where: any = { userId: ctx.userId, sourceType: 'inbox', sourceUid: inboxUid };
    if (targetType) where.targetType = targetType;
    if (targetUid) where.targetUid = targetUid;
    const links = await OriginLink.findAll({ where, transaction: trx });
    for (const link of links) await link.destroy({ transaction: trx });

    const remaining = await OriginLink.count({ where: { userId: ctx.userId, sourceType: 'inbox', sourceUid: inboxUid }, transaction: trx });
    const revision = (item.get('revision') as number) + 1;
    if (remaining === 0) {
      await item.update({ status: 'inbox', convertedType: null, convertedUid: null, revision }, { transaction: trx });
    } else {
      await item.update({ revision }, { transaction: trx });
    }
    await recordChange(trx, ctx, 'inbox', inboxUid, 'update', revision, { event: 'unlinked', removed: links.length });
    return { removed: links.length, inbox: serializeInbox(item), remaining };
  });
}

export async function inboxTargets(ctx: Ctx, inboxUid: string) {
  const links = await OriginLink.findAll({ where: { userId: ctx.userId, sourceType: 'inbox', sourceUid: inboxUid } });
  const out = [];
  for (const link of links) {
    const type = link.get('targetType') as string;
    const uid = link.get('targetUid') as string;
    let title = '';
    if (type === 'project') {
      const p = await Project.findOne({ where: { uid, userId: ctx.userId } });
      title = (p?.get('name') as string) || '';
    } else if (type === 'task') {
      const t = await Task.findOne({ where: { uid, userId: ctx.userId } });
      title = (t?.get('name') as string) || '';
    } else if (type === 'note') {
      const n = await Note.findOne({ where: { uid, userId: ctx.userId } });
      title = (n?.get('title') as string) || '';
    }
    out.push({ type, uid, title });
  }
  return { targets: out };
}
