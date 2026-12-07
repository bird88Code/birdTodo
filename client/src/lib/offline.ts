import { api } from './api';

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

export interface QueuedMutation {
  mutationId: string;
  type: MutationType;
  payload: any;
  entityType: 'task' | 'project' | 'inbox' | 'note' | 'event';
  entityUid: string;
  baseRevision?: number;
  optimistic?: { kind: string; snapshot: any };
  createdAt: string;
  accountId: number;
  attempts: number;
  lastError?: string;
  paused?: boolean;
}

export interface SyncConflict {
  mutationId: string;
  entityType: string;
  entityUid: string;
  local: unknown;
  server: unknown;
  message: string;
  createdAt: string;
  accountId: number;
}

// 沿用改名前的 IndexedDB 名称，保留待同步操作、冲突和本地草稿。
const DB_NAME = 'workbench';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('queue')) {
        const store = db.createObjectStore('queue', { keyPath: 'mutationId' });
        store.createIndex('accountId', 'accountId');
      }
      if (!db.objectStoreNames.contains('conflicts')) {
        const store = db.createObjectStore('conflicts', { keyPath: 'mutationId' });
        store.createIndex('accountId', 'accountId');
      }
      if (!db.objectStoreNames.contains('drafts')) {
        db.createObjectStore('drafts', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: 'queue' | 'conflicts' | 'drafts', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = fn(transaction.objectStore(store));
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => db.close();
  });
}

export function newMutationId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newClientUid(prefix = 'u') {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export async function enqueue(mutation: Omit<QueuedMutation, 'mutationId' | 'createdAt' | 'attempts' | 'accountId'>, accountId: number) {
  const record: QueuedMutation = {
    ...mutation,
    mutationId: newMutationId(),
    createdAt: new Date().toISOString(),
    accountId,
    attempts: 0,
  };
  await tx('queue', 'readwrite', (s) => s.put(record));
  return record;
}

export async function listQueue(accountId: number): Promise<QueuedMutation[]> {
  try {
    const rows = await tx<QueuedMutation[]>('queue', 'readonly', (s) => s.index('accountId').getAll(accountId));
    return (rows || []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function countQueue(accountId: number) {
  const rows = await listQueue(accountId);
  return rows.length;
}

export async function removeQueued(mutationId: string) {
  await tx('queue', 'readwrite', (s) => s.delete(mutationId));
}

export async function markPaused(mutationId: string, error: string) {
  const row = await tx<QueuedMutation>('queue', 'readonly', (s) => s.get(mutationId));
  if (!row) return;
  await tx('queue', 'readwrite', (s) => s.put({ ...row, paused: true, lastError: error }));
}

export async function bumpAttempt(attempts: number, mutationId: string, error: string) {
  const row = await tx<QueuedMutation>('queue', 'readonly', (s) => s.get(mutationId));
  if (!row) return;
  await tx('queue', 'readwrite', (s) => s.put({ ...row, attempts: attempts + 1, lastError: error }));
}

export async function listConflicts(accountId: number): Promise<SyncConflict[]> {
  try {
    const rows = await tx<SyncConflict[]>('conflicts', 'readonly', (s) => s.index('accountId').getAll(accountId));
    return rows || [];
  } catch {
    return [];
  }
}

export async function addConflict(conflict: SyncConflict) {
  await tx('conflicts', 'readwrite', (s) => s.put(conflict));
}

export async function removeConflict(mutationId: string) {
  await tx('conflicts', 'readwrite', (s) => s.delete(mutationId));
}

export async function saveDraftLocal(key: string, value: unknown) {
  await tx('drafts', 'readwrite', (s) => s.put({ key, value, savedAt: new Date().toISOString() }));
}

export async function readDraftLocal<T>(key: string): Promise<T | null> {
  const row = await tx<{ key: string; value: T }>('drafts', 'readonly', (s) => s.get(key));
  return row?.value ?? null;
}

let flushing = false;

/**
 * 回放离线队列：按提交顺序发送。冲突项暂停同一实体的后续变更，
 * 其他实体继续同步；服务端相同 mutationId 重放返回原结果。
 */
export async function flushQueue(accountId: number) {
  if (flushing) return { processed: 0, conflicts: 0 };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { processed: 0, conflicts: 0 };
  flushing = true;
  let processed = 0;
  let conflicts = 0;
  try {
    let queue = await listQueue(accountId);
    // 已暂停的实体跳过其后续变更
    const pausedEntities = new Set(queue.filter((q) => q.paused).map((q) => `${q.entityType}:${q.entityUid}`));
    const ready = queue.filter((q) => !q.paused && !pausedEntities.has(`${q.entityType}:${q.entityUid}`));
    for (let i = 0; i < ready.length; i += 10) {
      const batch = ready.slice(i, i + 10);
      if (!batch.length) break;
      const res = await api.post<{ results: any[] }>('/sync/mutations', {
        mutations: batch.map((b) => ({ mutationId: b.mutationId, type: b.type, payload: b.payload })),
      }).catch(() => null);
      if (!res) break;
      for (const result of res.results) {
        const original = batch.find((b) => b.mutationId === result.mutationId)!;
        if (result.status === 'ok') {
          await removeQueued(result.mutationId);
          processed += 1;
        } else if (result.status === 'conflict') {
          conflicts += 1;
          await markPaused(result.mutationId, result.error?.message || '版本冲突');
          await addConflict({
            mutationId: result.mutationId,
            entityType: original.entityType,
            entityUid: original.entityUid,
            local: original.optimistic?.snapshot ?? original.payload,
            server: result.error?.details?.current ?? null,
            message: result.error?.message || '版本冲突',
            createdAt: new Date().toISOString(),
            accountId,
          });
        } else {
          await bumpAttempt(original.attempts, result.mutationId, result.error?.message || '同步失败');
        }
      }
      queue = await listQueue(accountId);
    }
  } finally {
    flushing = false;
  }
  return { processed, conflicts };
}

/** 在线时的即时写入：先尝试直连，失败后落入队列 */
export async function mutate(
  accountId: number,
  mutation: Omit<QueuedMutation, 'mutationId' | 'createdAt' | 'attempts' | 'accountId'>
) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const queued = await enqueue(mutation, accountId);
    return { queued: true, mutation: queued, response: null as any };
  }
  try {
    const res = await api.post<{ results: any[] }>('/sync/mutations', {
      mutations: [{ mutationId: newMutationId(), type: mutation.type, payload: mutation.payload }],
    });
    const result = res.results?.[0];
    if (result?.status === 'ok') return { queued: false, mutation: null, response: result.response };
    if (result?.status === 'conflict') {
      throw Object.assign(new Error(result.error?.message || '版本冲突'), {
        code: result.error?.code,
        details: result.error?.details,
        status: 409,
      });
    }
    throw new Error(result?.error?.message || '保存失败');
  } catch (err: any) {
    if (err?.status === 401 || err?.code === 'unauthorized') throw err;
    if (err?.code === 'offline') {
      const queued = await enqueue(mutation, accountId);
      return { queued: true, mutation: queued, response: null as any };
    }
    throw err;
  }
}
