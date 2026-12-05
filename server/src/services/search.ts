import { Op } from 'sequelize';
import { InboxItem, Note, Project, Resource, Task } from '../db/models';
import { Ctx } from './base';
import { statusWhere } from './tasks';

export interface SearchQuery {
  q: string;
  type?: 'all' | 'task' | 'project' | 'inbox' | 'note' | 'resource';
  projectUid?: string;
  includeArchived?: boolean;
  limit?: number;
  cursor?: string;
}

function snippet(text: string | null | undefined, q: string, size = 90) {
  const source = (text || '').replace(/\s+/g, ' ');
  if (!source) return '';
  const idx = source.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return source.slice(0, size);
  const start = Math.max(0, idx - Math.floor(size / 3));
  return `${start > 0 ? '…' : ''}${source.slice(start, start + size)}${start + size < source.length ? '…' : ''}`;
}

/** 全局搜索：任务、项目、灵感、资料与附件名；只返回当前账号数据 */
export async function search(ctx: Ctx, query: SearchQuery) {
  const q = (query.q || '').trim();
  if (!q) return { items: [], total: 0, nextCursor: null };
  const like = `%${q}%`;
  const limit = Math.min(query.limit ?? 20, 50);
  const type = query.type ?? 'all';
  const items: any[] = [];

  let projectId: number | null = null;
  if (query.projectUid) {
    const project = await Project.findOne({ where: { uid: query.projectUid, userId: ctx.userId } });
    if (!project) return { items: [], total: 0, nextCursor: null };
    projectId = project.get('id') as number;
  }

  if (type === 'all' || type === 'task') {
    const where: any = {
      userId: ctx.userId,
      deletedAt: null,
      [Op.or]: [{ name: { [Op.iLike]: like } }, { note: { [Op.iLike]: like } }],
    };
    if (projectId) where.projectId = projectId;
    const rows = await Task.findAll({ where, order: [['updated_at', 'DESC']], limit });
    for (const row of rows) {
      items.push({
        type: 'task',
        uid: row.get('uid'),
        title: row.get('name'),
        snippet: snippet(row.get('note') as string, q),
        status: row.get('status'),
        projectUid: null,
        updatedAt: (row.get('updated_at') as Date).toISOString(),
        href: `/task/${row.get('uid')}`,
      });
    }
  }

  if (type === 'all' || type === 'project') {
    const where: any = {
      userId: ctx.userId,
      deletedAt: null,
      [Op.or]: [{ name: { [Op.iLike]: like } }, { description: { [Op.iLike]: like } }],
    };
    if (!query.includeArchived) where.archivedAt = null;
    const rows = await Project.findAll({ where, order: [['updated_at', 'DESC']], limit });
    for (const row of rows) {
      items.push({
        type: 'project',
        uid: row.get('uid'),
        title: row.get('name'),
        snippet: snippet(row.get('description') as string, q),
        status: row.get('status'),
        updatedAt: (row.get('updated_at') as Date).toISOString(),
        href: `/project/${row.get('uid')}`,
      });
    }
  }

  if (type === 'all' || type === 'inbox') {
    const where: any = {
      userId: ctx.userId,
      [Op.or]: [{ content: { [Op.iLike]: like } }, { title: { [Op.iLike]: like } }, { link: { [Op.iLike]: like } }],
    };
    const rows = await InboxItem.findAll({ where, order: [['updated_at', 'DESC']], limit });
    for (const row of rows) {
      items.push({
        type: 'inbox',
        uid: row.get('uid'),
        title: (row.get('title') as string) || snippet(row.get('content') as string, q, 40),
        snippet: snippet(row.get('content') as string, q),
        status: row.get('status'),
        updatedAt: (row.get('updated_at') as Date).toISOString(),
        href: `/inbox?focus=${row.get('uid')}`,
      });
    }
  }

  if (type === 'all' || type === 'note') {
    const where: any = {
      userId: ctx.userId,
      deletedAt: null,
      [Op.or]: [{ title: { [Op.iLike]: like } }, { bodyMarkdown: { [Op.iLike]: like } }],
    };
    if (projectId) where.projectId = projectId;
    const rows = await Note.findAll({ where, order: [['updated_at', 'DESC']], limit });
    for (const row of rows) {
      items.push({
        type: 'note',
        uid: row.get('uid'),
        title: row.get('title'),
        snippet: snippet(row.get('bodyMarkdown') as string, q),
        status: row.get('noteType'),
        projectId: row.get('projectId'),
        updatedAt: (row.get('updated_at') as Date).toISOString(),
        href: `/note/${row.get('uid')}`,
      });
    }
  }

  if (type === 'all' || type === 'resource') {
    const rows = await Resource.findAll({
      where: { userId: ctx.userId, filename: { [Op.iLike]: like } },
      order: [['id', 'DESC']],
      limit,
    });
    for (const row of rows) {
      items.push({
        type: 'resource',
        uid: row.get('uid'),
        title: row.get('filename'),
        snippet: row.get('url') || '',
        status: row.get('kind'),
        ownerType: row.get('ownerType'),
        ownerUid: row.get('ownerUid'),
        updatedAt: (row.get('created_at') as Date).toISOString(),
        href: row.get('url') || `/api/v1/workbench/resources/${row.get('uid')}/download`,
      });
    }
  }

  items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return { items: items.slice(0, limit), total: items.length, nextCursor: null, query: q };
}

/** 任务列表筛选条件的复用（供搜索与统计共享） */
export function taskFilterClause(status?: string) {
  return statusWhere(status);
}
