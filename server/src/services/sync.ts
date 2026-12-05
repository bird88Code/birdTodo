import crypto from 'node:crypto';
import { MutationReceipt } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx, withTransaction } from './base';
import { createTask, updateTask, transitionTask, batchTasks } from './tasks';
import { createProject, updateProject, setProjectPin } from './projects';
import { createInboxItem, updateInboxItem, convertInbox, unlinkInbox } from './inbox';
import { createNote, updateNote } from './notes';
import { createEvent, updateEvent } from './calendar';

export type MutationType =
  | 'task.create'
  | 'task.update'
  | 'task.transition'
  | 'task.batch'
  | 'project.create'
  | 'project.update'
  | 'project.pin'
  | 'inbox.create'
  | 'inbox.update'
  | 'inbox.convert'
  | 'inbox.unlink'
  | 'note.create'
  | 'note.update'
  | 'event.create'
  | 'event.update';

export interface MutationInput {
  mutationId: string;
  type: MutationType;
  uid?: string;
  payload?: any;
}

function hashPayload(type: string, payload: unknown) {
  return crypto.createHash('sha256').update(JSON.stringify({ type, payload })).digest('hex');
}

/**
 * 单个变更的执行表。全部写入经服务层，保证 REST、MCP、离线回放同一套规则。
 */
async function executeMutation(ctx: Ctx, mutation: MutationInput) {
  const p = mutation.payload ?? {};
  switch (mutation.type) {
    case 'task.create':
      return createTask(ctx, p);
    case 'task.update':
      return updateTask(ctx, p.uid ?? mutation.uid!, p);
    case 'task.transition':
      return transitionTask(ctx, p.uid ?? mutation.uid!, p.action, {
        baseRevision: p.baseRevision,
        cascadeSubtasks: p.cascadeSubtasks,
      });
    case 'task.batch':
      return batchTasks(ctx, p.uids ?? [], p.op);
    case 'project.create':
      return createProject(ctx, p);
    case 'project.update':
      return updateProject(ctx, p.uid ?? mutation.uid!, p);
    case 'project.pin':
      return setProjectPin(ctx, p.uid ?? mutation.uid!, p.pinned, p.order);
    case 'inbox.create':
      return createInboxItem(ctx, p);
    case 'inbox.update':
      return updateInboxItem(ctx, p.uid ?? mutation.uid!, p);
    case 'inbox.convert':
      return convertInbox(ctx, p.uid ?? mutation.uid!, p);
    case 'inbox.unlink':
      return unlinkInbox(ctx, p.uid ?? mutation.uid!, p.targetType, p.targetUid);
    case 'note.create':
      return createNote(ctx, p);
    case 'note.update':
      return updateNote(ctx, p.uid ?? mutation.uid!, p);
    case 'event.create':
      return createEvent(ctx, p);
    case 'event.update':
      return updateEvent(ctx, p.uid ?? mutation.uid!, p);
    default:
      throw ApiError.validation({ type: `不支持的变更类型：${mutation.type}` });
  }
}

export interface MutationResult {
  mutationId: string;
  status: 'ok' | 'conflict' | 'error' | 'dependency_wait';
  response?: unknown;
  error?: { code: string; message: string; details?: unknown };
  cursor?: string;
  replayed?: boolean;
}

/**
 * 离线队列回放。相同 mutationId + 相同内容返回原结果；相同编号不同内容返回 409。
 * 单个变更失败不影响其他实体，冲突项由客户端暂停该实体的后续变更。
 */
export async function applyMutations(ctx: Ctx, mutations: MutationInput[]) {
  const results: MutationResult[] = [];
  for (const mutation of mutations) {
    if (!mutation?.mutationId || !mutation.type) {
      results.push({
        mutationId: mutation?.mutationId ?? '',
        status: 'error',
        error: { code: 'validation_error', message: '缺少 mutationId 或 type' },
      });
      continue;
    }
    const requestHash = hashPayload(mutation.type, mutation.payload ?? null);
    const existing = await MutationReceipt.findOne({ where: { userId: ctx.userId, mutationId: mutation.mutationId } });
    if (existing) {
      if (existing.get('requestHash') === requestHash) {
        results.push({
          mutationId: mutation.mutationId,
          status: 'ok',
          response: existing.get('response'),
          replayed: true,
        });
      } else {
        results.push({
          mutationId: mutation.mutationId,
          status: 'conflict',
          error: { code: 'idempotency_conflict', message: '同一操作编号提交了不同内容' },
        });
      }
      continue;
    }

    try {
      const response = await withTransaction(async () => executeMutation(ctx, mutation));
      await MutationReceipt.create({
        userId: ctx.userId,
        mutationId: mutation.mutationId,
        requestHash,
        response: response as any,
      });
      results.push({ mutationId: mutation.mutationId, status: 'ok', response });
    } catch (err: any) {
      const status = err?.status === 409 && err?.code === 'version_conflict' ? 'conflict' : 'error';
      results.push({
        mutationId: mutation.mutationId,
        status,
        error: {
          code: err?.code || 'internal_error',
          message: err?.message || '执行失败',
          details: err?.details,
        },
      });
    }
  }
  return { results };
}
