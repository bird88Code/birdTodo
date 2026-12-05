import { NextFunction, Request, RequestHandler, Response } from 'express';
import { ApiError } from './errors';

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function parsePagination(req: Request) {
  return {
    cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
    limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
  };
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length ? value : undefined;
}

export function bool(value: unknown): boolean | undefined {
  if (value === 'true' || value === '1' || value === true) return true;
  if (value === 'false' || value === '0' || value === false) return false;
  return undefined;
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      code: err.code,
      message: err.message,
      fields: err.fields,
      details: err.details,
    });
    return;
  }
  if (err?.name === 'SequelizeUniqueConstraintError') {
    res.status(409).json({ code: 'conflict', message: '记录已存在' });
    return;
  }
  if (err?.status === 422) {
    res.status(422).json({ code: 'validation_error', message: err.message });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ code: 'payload_too_large', message: '请求体过大' });
    return;
  }
  // 日志不输出资料正文与令牌
  console.error('[api] unhandled', err?.message || err);
  res.status(500).json({ code: 'internal_error', message: '服务器内部错误' });
}

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ code: 'not_found', message: '接口不存在' });
}
