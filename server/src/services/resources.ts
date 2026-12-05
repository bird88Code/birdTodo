import fs from 'node:fs';
import path from 'node:path';
import { InboxItem, Note, Project, Resource, Task } from '../db/models';
import { ApiError } from '../lib/errors';
import { Ctx } from './base';
import { newUid } from '../lib/auth';
import { config } from '../config';

export async function addLinkResource(
  ctx: Ctx,
  input: { ownerType: string; ownerUid: string; url: string; filename?: string }
) {
  if (!/^https?:\/\//i.test(input.url || '')) throw ApiError.validation({ url: '链接需以 http(s) 开头' });
  const resource = await Resource.create({
    uid: newUid(),
    userId: ctx.userId,
    ownerType: input.ownerType,
    ownerUid: input.ownerUid,
    kind: 'url',
    url: input.url,
    filename: input.filename || input.url.slice(0, 120),
  });
  return serializeResource(resource);
}

export async function addFileResource(
  ctx: Ctx,
  input: { ownerType: string; ownerUid: string; file: Express.Multer.File }
) {
  if (!input.file) throw ApiError.validation({ file: '缺少文件' });
  const storedName = `${newUid()}-${input.file.originalname.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')}`;
  const target = path.join(config.uploadsDir, storedName);
  fs.renameSync(input.file.path, target);
  const resource = await Resource.create({
    uid: newUid(),
    userId: ctx.userId,
    ownerType: input.ownerType,
    ownerUid: input.ownerUid,
    kind: 'file',
    filename: input.file.originalname,
    storedName,
    size: input.file.size,
    mime: input.file.mimetype,
  });
  return serializeResource(resource);
}

export function serializeResource(row: any) {
  return {
    uid: row.get('uid') as string,
    ownerType: row.get('ownerType') as string,
    ownerUid: row.get('ownerUid') as string,
    kind: row.get('kind') as string,
    url: (row.get('url') as string) || null,
    filename: (row.get('filename') as string) || null,
    size: (row.get('size') as number) || null,
    mime: (row.get('mime') as string) || null,
    downloadUrl:
      (row.get('kind') as string) === 'file' ? `/api/v1/workbench/resources/${row.get('uid')}/download` : (row.get('url') as string),
    createdAt: (row.get('created_at') as Date).toISOString(),
  };
}

export async function listResources(ctx: Ctx, ownerType: string, ownerUid: string) {
  const rows = await Resource.findAll({
    where: { userId: ctx.userId, ownerType, ownerUid },
    order: [['id', 'ASC']],
  });
  return { items: rows.map(serializeResource) };
}

/** 鉴权下载：资源必须属于当前账号，且父记录仍可访问 */
export async function resolveDownload(ctx: Ctx, uid: string) {
  const resource = await Resource.findOne({ where: { uid, userId: ctx.userId } });
  if (!resource) throw ApiError.notFound('附件不存在');
  if ((resource.get('kind') as string) !== 'file') throw ApiError.validation({ uid: '该资源是外部链接' });

  const ownerType = resource.get('ownerType') as string;
  const ownerUid = resource.get('ownerUid') as string;
  const parentOk =
    ownerType === 'project'
      ? Boolean(await Project.findOne({ where: { uid: ownerUid, userId: ctx.userId } }))
      : ownerType === 'note'
      ? Boolean(await Note.findOne({ where: { uid: ownerUid, userId: ctx.userId } }))
      : ownerType === 'inbox'
      ? Boolean(await InboxItem.findOne({ where: { uid: ownerUid, userId: ctx.userId } }))
      : ownerType === 'task'
      ? Boolean(await Task.findOne({ where: { uid: ownerUid, userId: ctx.userId } }))
      : false;

  if (!parentOk) throw ApiError.forbidden('父记录不可访问');

  const stored = resource.get('storedName') as string;
  const filePath = path.join(config.uploadsDir, stored);
  if (!fs.existsSync(filePath)) throw ApiError.notFound('文件已丢失');
  return {
    filePath,
    filename: (resource.get('filename') as string) || 'download',
    mime: (resource.get('mime') as string) || 'application/octet-stream',
  };
}

export async function deleteResource(ctx: Ctx, uid: string) {
  const resource = await Resource.findOne({ where: { uid, userId: ctx.userId } });
  if (!resource) throw ApiError.notFound('附件不存在');
  if (resource.get('storedName')) {
    const filePath = path.join(config.uploadsDir, resource.get('storedName') as string);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  await resource.destroy();
  return { uid, deleted: true };
}
