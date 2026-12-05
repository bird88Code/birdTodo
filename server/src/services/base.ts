import { Transaction, Op } from 'sequelize';
import { sequelize } from '../db/models';
import { ChangeLog } from '../db/models';

export interface Ctx {
  userId: number;
  tz: string;
  actor: 'user' | 'ai' | 'system';
  weekStart: number;
}

export function ctxOf(user: { id: number; timezone: string; weekStart?: number }, actor: 'user' | 'ai' | 'system' = 'user'): Ctx {
  return {
    userId: user.id,
    tz: user.timezone || 'Asia/Shanghai',
    actor,
    weekStart: user.weekStart ?? 1,
  };
}

export async function withTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return sequelize.transaction(fn);
}

export async function recordChange(
  tx: Transaction,
  ctx: Ctx,
  entityType: string,
  entityUid: string,
  op: 'create' | 'update' | 'delete' | 'restore' | 'archive',
  revision: number | null,
  payload: unknown
) {
  await ChangeLog.create(
    {
      userId: ctx.userId,
      entityType,
      entityUid,
      op,
      revision,
      payload: payload ?? null,
      actor: ctx.actor,
    },
    { transaction: tx }
  );
}

export interface ChangeRow {
  seq: string | number;
  entityType: string;
  entityUid: string;
  op: string;
  revision: number | null;
  payload: unknown;
  actor: string;
  createdAt: Date;
}

export async function listChanges(userId: number, after: number, limit = 100) {
  const rows = await ChangeLog.findAll({
    where: { userId, seq: { [Op.gt]: after } },
    order: [['seq', 'ASC']],
    limit,
  });
  const items = rows.map((r) => ({
    seq: Number(r.get('seq')),
    entityType: r.get('entityType') as string,
    entityUid: r.get('entityUid') as string,
    op: r.get('op') as string,
    revision: (r.get('revision') as number) ?? null,
    payload: r.get('payload') as unknown,
    actor: r.get('actor') as string,
    createdAt: (r.get('created_at') as Date).toISOString(),
  }));
  const cursor = items.length ? items[items.length - 1].seq : after;
  return { items, cursor: String(cursor), hasMore: items.length === limit };
}
