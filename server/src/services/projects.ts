import { Op, Transaction } from 'sequelize';
import { Note, Project, Task, sequelize } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { newUid } from '../lib/auth';
import { rowLike, serializeNote, serializeProject, serializeTask } from '../serializers';
import { OPEN_STATUSES } from './tasks';
import { findProjectTemplate } from './templates';
import { pageSize } from './paging';
import { findNoteTemplate } from './templates';

export interface ProjectInput {
  uid?: string;
  name?: string;
  description?: string;
  type?: 'delivery' | 'ongoing';
  status?: string;
  areaId?: number | null;
  templateKey?: string;
  wipLimit?: number | null;
  nextStepText?: string | null;
  nextTaskUid?: string | null;
  color?: string | null;
  riskNote?: string | null;
  legacyId?: string;
}

const PROJECT_STATUSES = ['not_started', 'planned', 'in_progress', 'waiting', 'done', 'cancelled'];

export async function createProject(ctx: Ctx, input: ProjectInput, tx?: Transaction) {
  if (!input.name || !input.name.trim()) throw ApiError.validation({ name: '项目名称必填' });

  const run = async (trx: Transaction) => {
    const uid = input.uid?.trim() || newUid();
    const existing = await Project.findOne({ where: { uid }, transaction: trx });
    if (existing) return { project: existing, created: false };

    const template = input.templateKey ? findProjectTemplate(input.templateKey) : null;
    const project = await Project.create(
      {
        uid,
        userId: ctx.userId,
        name: input.name!.trim(),
        description: input.description ?? template?.description ?? '',
        status: input.status ?? 'not_started',
        isMaintenance: input.type ? input.type === 'ongoing' : template?.type === 'ongoing',
        areaId: input.areaId ?? null,
        wipLimit: input.wipLimit ?? null,
        nextStepText: input.nextStepText ?? null,
        nextTaskUid: input.nextTaskUid ?? null,
        color: input.color ?? null,
        templateKey: input.templateKey ?? null,
        riskNote: input.riskNote ?? null,
        revision: 1,
        legacyId: input.legacyId ?? null,
      },
      { transaction: trx }
    );

    if (template) {
      let order = 0;
      for (const key of template.notes) {
        const noteTemplate = findNoteTemplate(key);
        if (!noteTemplate) continue;
        const noteUid = newUid();
        const note = await Note.create(
          {
            uid: noteUid,
            userId: ctx.userId,
            projectId: project.get('id') as number,
            title: noteTemplate.title,
            bodyMarkdown: noteTemplate.body,
            noteType: noteTemplate.noteType,
            groupName: null,
            groupOrder: order,
            currentRevision: 1,
            templateKey: key,
            revision: 1,
          },
          { transaction: trx }
        );
        await sequelize.query(
          `INSERT INTO note_revisions (note_uid, user_id, revision, title, body_md, source)
           VALUES (:noteUid, :userId, 1, :title, :body, 'manual')`,
          {
            replacements: {
              noteUid,
              userId: ctx.userId,
              title: note.get('title'),
              body: note.get('bodyMarkdown'),
            },
            transaction: trx,
          }
        );
        order += 1;
      }
    }

    await recordChange(trx, ctx, 'project', uid, 'create', 1, { uid, name: project.get('name') });
    if (template) {
      await recordChange(trx, ctx, 'project', uid, 'update', 1, { event: 'template_applied', template: input.templateKey });
    }
    return { project, created: true };
  };

  const result = tx ? await run(tx) : await withTransaction(run);
  return { created: result.created, project: serializeProject(result.project) };
}

export async function updateProject(ctx: Ctx, uid: string, input: ProjectInput & { baseRevision?: number }) {
  return withTransaction(async (trx) => {
    const project = await Project.findOne({ where: { uid, userId: ctx.userId }, transaction: trx, lock: true });
    if (!project) throw ApiError.notFound('项目不存在');
    const currentRevision = project.get('revision') as number;
    if (typeof input.baseRevision === 'number' && input.baseRevision !== currentRevision) {
      throw ApiError.versionConflict(serializeProject(project));
    }

    const payload: any = { revision: currentRevision + 1 };
    if (input.name !== undefined) {
      if (!input.name.trim()) throw ApiError.validation({ name: '项目名称必填' });
      payload.name = input.name.trim();
    }
    if (input.description !== undefined) payload.description = input.description;
    if (input.status !== undefined) {
      if (!PROJECT_STATUSES.includes(input.status)) throw ApiError.validation({ status: '状态不合法' });
      payload.status = input.status;
    }
    if (input.type !== undefined) payload.isMaintenance = input.type === 'ongoing';
    if (input.areaId !== undefined) payload.areaId = input.areaId;
    if (input.wipLimit !== undefined) payload.wipLimit = input.wipLimit;
    if (input.nextStepText !== undefined) payload.nextStepText = input.nextStepText;
    if (input.nextTaskUid !== undefined) payload.nextTaskUid = input.nextTaskUid;
    if (input.color !== undefined) payload.color = input.color;
    if (input.riskNote !== undefined) payload.riskNote = input.riskNote;

    await project.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'project', uid, 'update', payload.revision, {
      fields: Object.keys(payload).filter((k) => k !== 'revision'),
    });
    return serializeProject(project);
  });
}

async function statsForProjects(ctx: Ctx, projectIds: number[]) {
  if (!projectIds.length) return new Map<number, any>();
  const [rows] = await sequelize.query(
    `SELECT project_id,
            count(*) FILTER (WHERE status IN (0,1,4,6,7) AND deleted_at IS NULL) AS open_count,
            count(*) FILTER (WHERE status = 7 AND deleted_at IS NULL) AS review_count,
            count(*) FILTER (WHERE status = 2 AND deleted_at IS NULL) AS done_count,
            count(*) FILTER (WHERE status = 1 AND deleted_at IS NULL) AS wip_count,
            count(*) FILTER (WHERE due_date < now() AND status IN (0,1,4,6,7) AND deleted_at IS NULL) AS overdue_count
     FROM tasks
     WHERE user_id = :userId AND project_id IN (:ids)
     GROUP BY project_id`,
    {
      replacements: { userId: ctx.userId, ids: projectIds },
    }
  );
  const map = new Map<number, any>();
  for (const row of rows as any[]) {
    map.set(Number(row.project_id), {
      openCount: Number(row.open_count),
      reviewCount: Number(row.review_count),
      doneCount: Number(row.done_count),
      wipCount: Number(row.wip_count),
      overdueCount: Number(row.overdue_count),
    });
  }
  return map;
}

export async function listProjects(
  ctx: Ctx,
  filter: {
    status?: string;
    type?: 'delivery' | 'ongoing';
    q?: string;
    includeArchived?: boolean;
    sort?: 'updated' | 'name' | 'activity';
    cursor?: string;
    limit?: number;
    pinnedOnly?: boolean;
    areaId?: number;
  } = {}
) {
  const where: any = { userId: ctx.userId, deletedAt: null };
  if (filter.status && filter.status !== 'all') where.status = filter.status;
  if (!filter.includeArchived) where.archivedAt = null;
  if (filter.pinnedOnly) where.pinToSidebar = true;
  if (filter.type) where.isMaintenance = filter.type === 'ongoing';
  if (filter.q) where.name = { [Op.iLike]: `%${filter.q}%` };
  if (filter.cursor) where.id = { [Op.gt]: Number(filter.cursor) };
  // 领域筛选（规格 §3.2 项目总览：按领域、类型、状态筛选）
  if (filter.areaId != null && Number.isFinite(Number(filter.areaId))) {
    where.areaId = Number(filter.areaId);
  }

  const limit = pageSize(filter.limit);
  const order: any =
    filter.sort === 'name' ? [['name', 'ASC']] : filter.pinnedOnly ? [['pinOrder', 'ASC']] : [['updated_at', 'DESC']];

  const rows = await Project.findAll({ where, order, limit: limit + 1 });
  const hasMore = rows.length > limit;
  const sliced = hasMore ? rows.slice(0, limit) : rows;
  const stats = await statsForProjects(
    ctx,
    sliced.map((r) => r.get('id') as number)
  );

  const items = [];
  for (const row of sliced) {
    const id = row.get('id') as number;
    const s = stats.get(id) ?? { openCount: 0, reviewCount: 0, doneCount: 0, wipCount: 0, overdueCount: 0 };
    const nextTask = row.get('nextTaskUid')
      ? await Task.findOne({ where: { uid: row.get('nextTaskUid') as string, userId: ctx.userId } })
      : await Task.findOne({
          where: { projectId: id, userId: ctx.userId, status: { [Op.in]: OPEN_STATUSES }, deletedAt: null },
          order: [['sortOrder', 'ASC'], ['id', 'ASC']],
        });
    items.push(
      serializeProject(row, {
        ...s,
        progress: s.doneCount + s.openCount > 0 ? Math.round((s.doneCount / (s.doneCount + s.openCount)) * 100) : 0,
        nextStep: nextTask
          ? { uid: nextTask.get('uid'), name: nextTask.get('name') }
          : row.get('nextStepText')
          ? { uid: null, name: row.get('nextStepText') }
          : null,
      })
    );
  }
  return { items, nextCursor: hasMore ? String(sliced[sliced.length - 1].get('id')) : null };
}

export async function getProject(ctx: Ctx, uid: string) {
  const project = await Project.findOne({ where: { uid, userId: ctx.userId, deletedAt: null } });
  if (!project) throw ApiError.notFound('项目不存在');
  const id = project.get('id') as number;
  const stats = (await statsForProjects(ctx, [id])).get(id) ?? {
    openCount: 0,
    reviewCount: 0,
    doneCount: 0,
    wipCount: 0,
    overdueCount: 0,
  };

  const openTasks = await Task.findAll({
    where: { projectId: id, userId: ctx.userId, status: { [Op.in]: OPEN_STATUSES }, deletedAt: null, isChecklistItem: false },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
    limit: 50,
  });
  const recentNotes = await Note.findAll({
    where: { projectId: id, userId: ctx.userId, deletedAt: null },
    order: [['updated_at', 'DESC']],
    limit: 5,
  });
  const [activity] = await sequelize.query(
    `SELECT seq, entity_type, entity_uid, op, revision, payload, actor, created_at
     FROM change_log WHERE user_id = :userId AND entity_type IN ('project','note','task')
       AND (entity_uid = :uid OR payload->>'projectUid' = :uid)
     ORDER BY seq DESC LIMIT 12`,
    { replacements: { userId: ctx.userId, uid } }
  );

  const nextTask = project.get('nextTaskUid')
    ? openTasks.find((t) => t.get('uid') === project.get('nextTaskUid')) ??
      (await Task.findOne({ where: { uid: project.get('nextTaskUid') as string, userId: ctx.userId } }))
    : openTasks[0] ?? null;

  return {
    project: serializeProject(project, {
      ...stats,
      progress: stats.doneCount + stats.openCount > 0 ? Math.round((stats.doneCount / (stats.doneCount + stats.openCount)) * 100) : 0,
      nextStep: nextTask
        ? { uid: nextTask.get('uid'), name: nextTask.get('name') }
        : project.get('nextStepText')
        ? { uid: null, name: project.get('nextStepText') }
        : null,
    }),
    openTasks: openTasks.map((t) => serializeTask(t, ctx, { projectUid: uid })),
    recentNotes: recentNotes.map((n) => serializeNote(rowLike({ ...n.get({ plain: true }), projectUid: uid }))),
    activity: (activity as any[]).map((a) => ({
      seq: Number(a.seq),
      entityType: a.entity_type,
      entityUid: a.entity_uid,
      op: a.op,
      actor: a.actor,
      payload: a.payload,
      createdAt: new Date(a.created_at).toISOString(),
    })),
    wip: {
      limit: project.get('wipLimit') as number | null,
      count: stats.wipCount,
      overLimit: Boolean(project.get('wipLimit')) && stats.wipCount > (project.get('wipLimit') as number),
    },
  };
}

export async function setProjectPin(ctx: Ctx, uid: string, pinned: boolean, order?: number) {
  return withTransaction(async (trx) => {
    const project = await Project.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!project) throw ApiError.notFound('项目不存在');
    const payload: any = {
      pinToSidebar: pinned,
      pinOrder: order ?? (pinned ? Date.now() % 100000 : 0),
      revision: (project.get('revision') as number) + 1,
    };
    await project.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'project', uid, 'update', payload.revision, { event: pinned ? 'pinned' : 'unpinned' });
    return serializeProject(project);
  });
}

export async function reorderPinnedProjects(ctx: Ctx, uids: string[]) {
  return withTransaction(async (trx) => {
    let order = 0;
    for (const uid of uids) {
      const project = await Project.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
      if (!project) continue;
      await project.update(
        { pinOrder: order, pinToSidebar: true, revision: (project.get('revision') as number) + 1 },
        { transaction: trx }
      );
      order += 1;
    }
    await recordChange(trx, ctx, 'project', 'pinned-order', 'update', null, { uids });
    return { order: uids };
  });
}

export async function archiveProject(ctx: Ctx, uid: string, keepRecurring: boolean) {
  return withTransaction(async (trx) => {
    const project = await Project.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!project) throw ApiError.notFound('项目不存在');
    const id = project.get('id') as number;

    const recurring = await Task.findAll({
      where: { projectId: id, userId: ctx.userId, recurrenceType: { [Op.ne]: 'none' }, deletedAt: null },
      transaction: trx,
    });

    if (!keepRecurring) {
      for (const task of recurring) {
        await task.update(
          { recurrenceType: 'none', recurrenceInterval: null, revision: (task.get('revision') as number) + 1 },
          { transaction: trx }
        );
        await recordChange(trx, ctx, 'task', task.get('uid') as string, 'update', (task.get('revision') as number) + 1, {
          event: 'recurrence_stopped_by_archive',
        });
      }
    }

    const payload = {
      archivedAt: new Date(),
      status: project.get('status') === 'done' ? 'done' : project.get('status'),
      revision: (project.get('revision') as number) + 1,
    };
    await project.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'project', uid, 'archive', payload.revision, {
      keepRecurring,
      stoppedRecurring: recurring.length,
    });
    return {
      ...serializeProject(project),
      stoppedRecurring: keepRecurring ? 0 : recurring.length,
      keptRecurring: keepRecurring ? recurring.length : 0,
    };
  });
}

export async function unarchiveProject(ctx: Ctx, uid: string) {
  return withTransaction(async (trx) => {
    const project = await Project.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!project) throw ApiError.notFound('项目不存在');
    const payload = { archivedAt: null, revision: (project.get('revision') as number) + 1 };
    await project.update(payload, { transaction: trx });
    await recordChange(trx, ctx, 'project', uid, 'restore', payload.revision, {});
    return serializeProject(project);
  });
}

export async function deleteProject(ctx: Ctx, uid: string) {
  return withTransaction(async (trx) => {
    const project = await Project.findOne({ where: { uid, userId: ctx.userId }, transaction: trx });
    if (!project) throw ApiError.notFound('项目不存在');
    const revision = (project.get('revision') as number) + 1;
    await project.update({ deletedAt: new Date(), revision }, { transaction: trx });
    await recordChange(trx, ctx, 'project', uid, 'delete', revision, {});
    return { uid, deleted: true };
  });
}

/** 看板：按状态分列，含进行中软上限判断 */
export async function projectBoard(ctx: Ctx, uid: string) {
  const project = await Project.findOne({ where: { uid, userId: ctx.userId } });
  if (!project) throw ApiError.notFound('项目不存在');
  const id = project.get('id') as number;
  const tasks = await Task.findAll({
    where: { projectId: id, userId: ctx.userId, deletedAt: null, isChecklistItem: false, status: { [Op.ne]: 3 } },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
  });
  const columns = [
    { key: 'not_started', label: '待做', statuses: [0, 6] },
    { key: 'in_progress', label: '进行中', statuses: [1] },
    { key: 'waiting', label: '等待', statuses: [4] },
    { key: 'in_review', label: '待验收', statuses: [7] },
    { key: 'done', label: '完成', statuses: [2] },
  ];
  const serialized = tasks.map((t) => serializeTask(t, ctx, { projectUid: uid }));
  return {
    projectUid: uid,
    wipLimit: project.get('wipLimit') as number | null,
    columns: columns.map((col) => {
      const items = serialized.filter((t) => col.statuses.includes(t.statusCode));
      return {
        ...col,
        items,
        count: items.length,
        overLimit: col.key === 'in_progress' && Boolean(project.get('wipLimit')) && items.length > (project.get('wipLimit') as number),
      };
    }),
  };
}
