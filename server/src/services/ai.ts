import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { AiDraft, Note, Project, Task, sequelize } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, recordChange, withTransaction } from './base';
import { newUid } from '../lib/auth';
import { serializeNote, serializeProject, serializeTask } from '../serializers';
import { createNote, updateNote } from './notes';
import { createTask, updateTask, OPEN_STATUSES } from './tasks';

export type EvidenceStatus = 'confirmed' | 'needs_verification' | 'proposed';

export interface SourceRef {
  key: string;
  type: 'idea' | 'note' | 'task' | 'repo' | 'commit' | 'url' | 'file' | 'manual';
  targetUid?: string;
  url?: string;
  label?: string;
  path?: string;
  commit?: string;
}

export interface Proposal {
  key: string;
  action: 'update_project' | 'add_note' | 'update_note' | 'add_task' | 'update_task';
  title?: string;
  bodyMarkdown?: string;
  noteType?: string;
  targetUid?: string;
  baseRevision?: number;
  sourceKeys?: string[];
  evidenceStatus?: EvidenceStatus;
  importance?: 'low' | 'medium' | 'high';
  acceptance?: string;
  projectFields?: Record<string, unknown>;
  due?: unknown;
  start?: unknown;
}

export interface DraftPayload {
  schemaVersion?: number;
  kind: 'project_import' | 'project_update' | 'review';
  projectUid?: string | null;
  projectName?: string;
  projectType?: 'delivery' | 'ongoing';
  baseRevision?: number;
  title?: string;
  sourceRefs?: SourceRef[];
  proposals?: Proposal[];
  note?: string;
}

const MAX_PROPOSALS = 80;

function canonicalHash(payload: DraftPayload) {
  const stable = {
    kind: payload.kind,
    projectUid: payload.projectUid ?? null,
    title: payload.title ?? '',
    sourceRefs: payload.sourceRefs ?? [],
    proposals: payload.proposals ?? [],
  };
  return crypto.createHash('sha256').update(JSON.stringify(stable)).digest('hex');
}

function validateDraft(payload: DraftPayload) {
  if (!payload || typeof payload !== 'object') throw ApiError.validation({ body: '草稿必须是 JSON 对象' });
  if (!['project_import', 'project_update', 'review'].includes(payload.kind)) {
    throw ApiError.validation({ kind: 'kind 只能是 project_import / project_update / review' });
  }
  if (payload.kind !== 'project_import' && !payload.projectUid) {
    throw ApiError.validation({ projectUid: '该类型草稿必须绑定现存项目' });
  }
  if (payload.kind === 'project_import' && !payload.projectName?.trim() && !payload.projectUid) {
    throw ApiError.validation({ projectName: '导入草稿需要项目名称' });
  }
  const proposals = payload.proposals ?? [];
  if (proposals.length > MAX_PROPOSALS) throw ApiError.validation({ proposals: `单次最多 ${MAX_PROPOSALS} 条建议` });
  const keys = new Set<string>();
  const sourceKeys = new Set((payload.sourceRefs ?? []).map((s) => s.key));
  for (const p of proposals) {
    if (!p.key) throw ApiError.validation({ proposals: '每条建议都需要 key' });
    if (keys.has(p.key)) throw ApiError.validation({ proposals: `建议 key 重复：${p.key}` });
    keys.add(p.key);
    if (!['update_project', 'add_note', 'update_note', 'add_task', 'update_task'].includes(p.action)) {
      throw ApiError.validation({ proposals: `不支持的动作：${p.action}` });
    }
    if ((p.bodyMarkdown ?? '').length > 40000) throw ApiError.validation({ proposals: `${p.key} 正文过长` });
    if ((p.action === 'update_note' || p.action === 'update_task') && !p.targetUid) {
      throw ApiError.validation({ proposals: `${p.key} 需要 targetUid` });
    }
    if (p.evidenceStatus === 'confirmed' && !(p.sourceKeys ?? []).length) {
      throw ApiError.validation({ proposals: `${p.key} 标记为已确认时必须绑定来源` });
    }
    for (const key of p.sourceKeys ?? []) {
      if (sourceKeys.size && !sourceKeys.has(key)) {
        throw ApiError.validation({ proposals: `${p.key} 引用了未声明的来源 ${key}` });
      }
    }
  }
}

/** 提交草稿。同一项目 + 相同内容重复提交返回原草稿（不重复创建）。 */
export async function submitDraft(ctx: Ctx, payload: DraftPayload) {
  validateDraft(payload);
  const hash = canonicalHash(payload);

  const existing = await AiDraft.findOne({
    where: {
      userId: ctx.userId,
      projectUid: payload.projectUid ?? '',
      kind: payload.kind,
      payloadHash: hash,
    },
  });
  if (existing) {
    return { draft: serializeDraft(existing), deduped: true };
  }

  let projectId: number | null = null;
  if (payload.projectUid) {
    const project = await Project.findOne({ where: { uid: payload.projectUid, userId: ctx.userId } });
    if (!project) throw ApiError.notFound('项目不存在');
    projectId = project.get('id') as number;
  }

  const draft = await withTransaction(async (trx) => {
    const created = await AiDraft.create(
      {
        uid: newUid(),
        userId: ctx.userId,
        projectId,
        projectUid: payload.projectUid ?? null,
        kind: payload.kind,
        title: payload.title ?? payload.projectName ?? '整理草稿',
        // pending = 待人工审阅；应用后变 applied
        status: 'pending',
        baseRevision: payload.baseRevision ?? null,
        schemaVersion: payload.schemaVersion ?? 1,
        sourceRefs: payload.sourceRefs ?? [],
        proposals: payload.proposals ?? [],
        payloadHash: hash,
      },
      { transaction: trx }
    );
    await recordChange(trx, ctx, 'draft', created.get('uid') as string, 'create', 1, {
      kind: payload.kind,
      projectUid: payload.projectUid ?? null,
      proposalCount: (payload.proposals ?? []).length,
    });
    return created;
  });
  return { draft: serializeDraft(draft), deduped: false };
}

export function serializeDraft(draft: any) {
  return {
    uid: draft.get('uid') as string,
    kind: draft.get('kind') as string,
    status: draft.get('status') as string,
    title: (draft.get('title') as string) || '',
    projectUid: (draft.get('projectUid') as string) || null,
    baseRevision: (draft.get('baseRevision') as number) ?? null,
    schemaVersion: (draft.get('schemaVersion') as number) ?? 1,
    sourceRefs: (draft.get('sourceRefs') as unknown[]) || [],
    proposals: (draft.get('proposals') as unknown[]) || [],
    selectedKeys: (draft.get('selectedKeys') as string[]) || null,
    appliedResult: (draft.get('appliedResult') as unknown) || null,
    appliedAt: draft.get('appliedAt') ? (draft.get('appliedAt') as Date).toISOString() : null,
    createdAt: (draft.get('created_at') as Date).toISOString(),
  };
}

export async function getDraft(ctx: Ctx, uid: string) {
  const draft = await AiDraft.findOne({ where: { uid, userId: ctx.userId } });
  if (!draft) throw ApiError.notFound('草稿不存在');
  return { draft: serializeDraft(draft), diff: await diffDraft(ctx, draft) };
}

/** 预览差异：按建议类型给出「新增 / 修改 / 已存在」的对照 */
export async function diffDraft(ctx: Ctx, draft: any) {
  const proposals = (draft.get('proposals') as Proposal[]) || [];
  const projectUid = draft.get('projectUid') as string | null;
  await null;
  const project = projectUid ? await Project.findOne({ where: { uid: projectUid, userId: ctx.userId } }) : null;
  const rows = [];
  for (const p of proposals) {
    if (p.action === 'add_note') {
      const sameTitle = project
        ? await Note.findOne({
            where: { userId: ctx.userId, projectId: project.get('id') as number, title: p.title ?? '', deletedAt: null },
          })
        : null;
      rows.push({
        key: p.key,
        action: p.action,
        title: p.title,
        changeType: sameTitle ? 'note_exists' : 'new_note',
        existing: sameTitle ? { uid: sameTitle.get('uid'), title: sameTitle.get('title'), revision: sameTitle.get('revision') } : null,
        preview: p.bodyMarkdown ?? '',
      });
    } else if (p.action === 'add_task') {
      const sameTitle = project
        ? await Task.findOne({
            where: { userId: ctx.userId, projectId: project.get('id') as number, name: p.title ?? '', deletedAt: null },
          })
        : null;
      rows.push({
        key: p.key,
        action: p.action,
        title: p.title,
        changeType: sameTitle ? 'task_title_exists' : 'new_task',
        existing: sameTitle ? { uid: sameTitle.get('uid'), name: sameTitle.get('name'), status: sameTitle.get('status') } : null,
      });
    } else if (p.action === 'update_note') {
      const note = p.targetUid ? await Note.findOne({ where: { uid: p.targetUid, userId: ctx.userId } }) : null;
      rows.push({
        key: p.key,
        action: p.action,
        title: p.title || (note?.get('title') as string) || '',
        changeType: note ? 'update_note' : 'missing_target',
        existing: note ? { uid: note.get('uid'), revision: note.get('revision'), bodyMarkdown: note.get('bodyMarkdown') } : null,
        preview: p.bodyMarkdown ?? '',
        versionMismatch: Boolean(note && p.baseRevision != null && p.baseRevision !== (note.get('revision') as number)),
      });
    } else if (p.action === 'update_task') {
      const task = p.targetUid ? await Task.findOne({ where: { uid: p.targetUid, userId: ctx.userId } }) : null;
      rows.push({
        key: p.key,
        action: p.action,
        title: p.title || (task?.get('name') as string) || '',
        changeType: task ? 'update_task' : 'missing_target',
        existing: task ? { uid: task.get('uid'), revision: task.get('revision'), status: task.get('status') } : null,
        versionMismatch: Boolean(task && p.baseRevision != null && p.baseRevision !== (task.get('revision') as number)),
      });
    } else if (p.action === 'update_project') {
      rows.push({
        key: p.key,
        action: p.action,
        title: p.title || '更新项目字段',
        changeType: project ? 'update_project' : 'missing_target',
        existing: project ? serializeProject(project) : null,
        fields: p.projectFields ?? {},
      });
    }
  }
  return {
    projectUid,
    projectRevision: project ? (project.get('revision') as number) : null,
    draftBaseRevision: (draft.get('baseRevision') as number) ?? null,
    rows,
    summary: {
      newNotes: rows.filter((r) => r.changeType === 'new_note').length,
      newTasks: rows.filter((r) => r.changeType === 'new_task').length,
      updates: rows.filter((r) => String(r.changeType).startsWith('update')).length,
      versionMismatch: rows.filter((r) => (r as any).versionMismatch).length,
    },
  };
}

export interface ApplyDraftInput {
  keys?: string[];
  draftVersion?: number;
  baseRevision?: number;
  mutationId?: string;
}

/**
 * 应用选中建议。只影响被选中的项；任务创建按草稿 + 建议键幂等；
 * 目标记录版本不一致时返回 409，草稿与项目原数据都保留。
 */
export async function applyDraft(ctx: Ctx, uid: string, input: ApplyDraftInput) {
  return withTransaction(async (trx) => {
    const draft = await AiDraft.findOne({ where: { uid, userId: ctx.userId }, transaction: trx, lock: true });
    if (!draft) throw ApiError.notFound('草稿不存在');

    const proposals = (draft.get('proposals') as Proposal[]) || [];
    const allKeys = proposals.map((p) => p.key);
    const selected = input.keys && input.keys.length ? input.keys : allKeys;
    const unknown = selected.filter((k) => !allKeys.includes(k));
    if (unknown.length) throw ApiError.validation({ keys: `未知建议：${unknown.join(', ')}` });

    const appliedBefore = (draft.get('appliedResult') as any) || null;
    if (draft.get('status') === 'applied' && appliedBefore) {
      const sameSelection =
        JSON.stringify((appliedBefore.keys as string[]).slice().sort()) === JSON.stringify(selected.slice().sort());
      if (sameSelection) {
        return { draft: serializeDraft(draft), applied: false, deduped: true, result: appliedBefore };
      }
    }

    let projectUid = draft.get('projectUid') as string | null;
    let project = projectUid ? await Project.findOne({ where: { uid: projectUid, userId: ctx.userId }, transaction: trx }) : null;

    // 项目级版本校验：草稿基于的版本必须仍是当前版本，或调用方显式声明接受当前版本
    if (project && draft.get('kind') === 'project_update') {
      const current = project.get('revision') as number;
      const expected = input.baseRevision ?? (draft.get('baseRevision') as number | null);
      if (expected != null && expected !== current && input.baseRevision !== current) {
        throw ApiError.versionConflict(
          {
            project: serializeProject(project),
            draft: { uid, baseRevision: draft.get('baseRevision') },
            rows: (await diffDraft(ctx, draft)).rows.filter((r) => (r as any).versionMismatch),
          },
          '项目已在其他设备更新，请重新打开预览确认'
        );
      }
    }

    if (draft.get('kind') === 'project_import' && !project) {
      const { createProject } = await import('./projects');
      const created = await createProject(
        ctx,
        {
          name: (draft.get('title') as string) || '导入的项目',
          description: '',
          type: 'delivery',
        },
        trx
      );
      project = await Project.findOne({ where: { uid: created.project.uid, userId: ctx.userId }, transaction: trx });
      projectUid = created.project.uid;
      await draft.update({ projectUid, projectId: project!.get('id') as number }, { transaction: trx });
    }

    const result: any = {
      keys: selected,
      created: { notes: [] as string[], tasks: [] as string[] },
      updated: { notes: [] as string[], tasks: [] as string[], project: null as string | null },
      skipped: [] as { key: string; reason: string }[],
    };

    for (const key of selected) {
      const p = proposals.find((x) => x.key === key)!;
      try {
        if (p.action === 'update_project' && project) {
          const fields = { ...(p.projectFields ?? {}) } as any;
          const payload: any = { revision: (project.get('revision') as number) + 1 };
          if (typeof fields.name === 'string' && fields.name.trim()) payload.name = fields.name.trim();
          if (typeof fields.description === 'string') payload.description = fields.description;
          if (typeof fields.nextStepText === 'string') payload.nextStepText = fields.nextStepText;
          if (typeof fields.status === 'string') payload.status = fields.status;
          await project.update(payload, { transaction: trx });
          result.updated.project = project.get('uid') as string;
          await recordChange(trx, ctx, 'project', project.get('uid') as string, 'update', payload.revision, {
            event: 'ai_draft_applied',
            draftUid: uid,
            proposalKey: key,
          });
        } else if (p.action === 'add_note') {
          const note = await createNote(
            ctx,
            {
              projectUid,
              title: p.title || 'AI 整理内容',
              bodyMarkdown: p.bodyMarkdown ?? '',
              noteType: (p.noteType as any) || 'note',
              revisionSource: 'ai_draft',
              draftUid: uid,
              sourceRefs: (p.sourceKeys ?? []).map((sk) => {
                const ref = ((draft.get('sourceRefs') as SourceRef[]) || []).find((s) => s.key === sk);
                return ref ? { type: ref.type, targetUid: ref.targetUid, url: ref.url, label: ref.label, key: ref.key } : { key: sk };
              }),
            },
            trx
          );
          result.created.notes.push(note.uid);
          await recordChange(trx, ctx, 'note', note.uid, 'update', 1, {
            event: 'ai_draft_applied',
            draftUid: uid,
            proposalKey: key,
          });
        } else if (p.action === 'update_note') {
          const note = await Note.findOne({ where: { uid: p.targetUid!, userId: ctx.userId }, transaction: trx });
          if (!note) {
            result.skipped.push({ key, reason: '目标资料不存在' });
            continue;
          }
          if (p.baseRevision != null && p.baseRevision !== (note.get('revision') as number)) {
            result.skipped.push({ key, reason: '目标资料版本已变化' });
            continue;
          }
          const updated = await updateNote(ctx, p.targetUid!, {
            title: p.title || (note.get('title') as string),
            bodyMarkdown: p.bodyMarkdown ?? (note.get('bodyMarkdown') as string),
            revisionSource: 'ai_draft',
            draftUid: uid,
          });
          result.updated.notes.push(updated.uid);
        } else if (p.action === 'add_task') {
          const existingTask = await Task.findOne({
            where: { userId: ctx.userId, projectId: project!.get('id') as number, deletedAt: null, name: p.title ?? '' },
            transaction: trx,
          });
          if (existingTask && p.evidenceStatus !== 'confirmed') {
            result.skipped.push({ key, reason: '同名任务已存在，未重复创建' });
            continue;
          }
          const task = await createTask(
            ctx,
            {
              name: p.title || '新任务',
              projectUid,
              note: p.bodyMarkdown ?? null,
              start: p.start ?? null,
              due: p.due ?? null,
              legacyId: `draft:${uid}:${p.key}`,
            },
            trx
          );
          result.created.tasks.push(task.task.uid as string);
          await recordChange(trx, ctx, 'task', task.task.uid as string, 'update', 1, {
            event: 'ai_draft_applied',
            draftUid: uid,
            proposalKey: key,
          });
        } else if (p.action === 'update_task') {
          const task = await Task.findOne({ where: { uid: p.targetUid!, userId: ctx.userId }, transaction: trx });
          if (!task) {
            result.skipped.push({ key, reason: '目标任务不存在' });
            continue;
          }
          if (p.baseRevision != null && p.baseRevision !== (task.get('revision') as number)) {
            result.skipped.push({ key, reason: '目标任务版本已变化' });
            continue;
          }
          const updated = await updateTask(
            ctx,
            p.targetUid!,
            { name: p.title || (task.get('name') as string), note: p.bodyMarkdown ?? (task.get('note') as string) },
            trx
          );
          result.updated.tasks.push(updated.uid);
        }
      } catch (err: any) {
        result.skipped.push({ key, reason: err?.message || '应用失败' });
      }
    }

    const revision = (draft.get('revision') as number) || 1;
    await draft.update(
      {
        status: 'applied',
        selectedKeys: selected,
        appliedResult: result,
        appliedAt: new Date(),
        revision: revision + 1,
      },
      { transaction: trx }
    );

    // 一次应用只生成一条项目活动记录
    if (project) {
      await recordChange(trx, ctx, 'project', project.get('uid') as string, 'update', null, {
        event: 'ai_draft_applied',
        draftUid: uid,
        keys: selected,
        createdNotes: result.created.notes.length,
        createdTasks: result.created.tasks.length,
      });
    }

    return { draft: serializeDraft(draft), applied: true, deduped: false, result };
  });
}

export async function listDrafts(ctx: Ctx, projectUid?: string) {
  const where: any = { userId: ctx.userId };
  if (projectUid) where.projectUid = projectUid;
  const rows = await AiDraft.findAll({ where, order: [['created_at', 'DESC']], limit: 50 });
  return { items: rows.map(serializeDraft) };
}

/** 给现有 AI 的整理上下文（避免一次把全部附件塞进模型） */
export async function projectContext(ctx: Ctx, uid: string) {
  const project = await Project.findOne({ where: { uid, userId: ctx.userId, deletedAt: null } });
  if (!project) throw ApiError.notFound('项目不存在');
  const id = project.get('id') as number;
  const tasks = await Task.findAll({
    where: { projectId: id, userId: ctx.userId, deletedAt: null, isChecklistItem: false },
    order: [['sortOrder', 'ASC'], ['id', 'ASC']],
    limit: 100,
  });
  const notes = await Note.findAll({
    where: { projectId: id, userId: ctx.userId, deletedAt: null },
    order: [['updated_at', 'DESC']],
    limit: 30,
  });
  return {
    project: serializeProject(project),
    summary: {
      name: project.get('name'),
      description: project.get('description'),
      status: project.get('status'),
      type: project.get('isMaintenance') ? 'ongoing' : 'delivery',
      nextStep: project.get('nextStepText'),
    },
    openTasks: tasks
      .filter((t) => OPEN_STATUSES.includes(t.get('status') as number))
      .map((t) => ({ uid: t.get('uid'), name: t.get('name'), status: t.get('status'), dueDate: t.get('dueDate') })),
    doneTasks: tasks.filter((t) => t.get('status') === 2).map((t) => ({ uid: t.get('uid'), name: t.get('name'), completedAt: t.get('completedAt') })),
    notes: notes.map((n) => ({
      uid: n.get('uid'),
      title: n.get('title'),
      noteType: n.get('noteType'),
      revision: n.get('revision'),
      excerpt: String(n.get('bodyMarkdown') || '').slice(0, 400),
      updatedAt: n.get('updated_at'),
    })),
    revision: project.get('revision'),
    instructions:
      '请输出 schemaVersion=1 的整理草稿 JSON：kind 取 project_update 或 review，projectUid 用上面的 uid，baseRevision 用 revision；proposals 里每条带 key/action/title/sourceKeys/evidenceStatus，已确认项必须绑定来源。',
  };
}

/** AI 令牌签发与吊销 */
export async function issueAiToken(ctx: Ctx) {
  const { User } = await import('../db/models');
  const { hashCode } = await import('../lib/auth');
  const token = `wb_ai_${crypto.randomBytes(24).toString('base64url')}`;
  const user = await User.findByPk(ctx.userId);
  if (!user) throw ApiError.notFound('账号不存在');
  await user.update({ aiTokenHash: hashCode(token), aiTokenCreatedAt: new Date(), aiTokenLastUsedAt: null });
  return { token, createdAt: new Date().toISOString() };
}

export async function revokeAiToken(ctx: Ctx) {
  const { User } = await import('../db/models');
  const user = await User.findByPk(ctx.userId);
  if (!user) throw ApiError.notFound('账号不存在');
  await user.update({ aiTokenHash: null, aiTokenCreatedAt: null, aiTokenLastUsedAt: null });
  return { revoked: true };
}

export async function aiTokenStatus(ctx: Ctx) {
  const { User } = await import('../db/models');
  const user = await User.findByPk(ctx.userId);
  if (!user) throw ApiError.notFound('账号不存在');
  const hash = user.get('aiTokenHash') as string | null;
  return {
    active: Boolean(hash),
    createdAt: user.get('aiTokenCreatedAt') ? (user.get('aiTokenCreatedAt') as Date).toISOString() : null,
    lastUsedAt: user.get('aiTokenLastUsedAt') ? (user.get('aiTokenLastUsedAt') as Date).toISOString() : null,
    prefix: hash ? 'wb_ai_…' : null,
  };
}

/** 供 MCP 与项目页使用的整理指令（可直接粘给 Codex / Claude Code） */
export async function buildInstruction(ctx: Ctx, projectUid?: string) {
  const context = projectUid ? await projectContext(ctx, projectUid) : null;
  return {
    instruction: [
      '你是我的项目整理助手。请阅读我指定的仓库、笔记与素材，输出一份 JSON 草稿。',
      '字段：schemaVersion=1，kind=project_update（或 review），projectUid，baseRevision，title，sourceRefs[]，proposals[]。',
      'proposals 每条需要 key、action（update_project / add_note / update_note / add_task / update_task）、title、bodyMarkdown、sourceKeys、evidenceStatus。',
      'evidenceStatus：confirmed（必须绑定可追踪来源）/ needs_verification（待核实）/ proposed（建议）。',
      '不要编造未看到的实现细节；空字段保持待补；未提供日期的任务不要填日期。',
    ].join('\n'),
    context,
    endpoint: {
      submit: 'POST /api/v1/workbench/ai/drafts',
      context: projectUid ? `GET /api/v1/workbench/projects/${projectUid}/context` : null,
    },
  };
}
