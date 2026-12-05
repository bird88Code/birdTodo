export type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'version_conflict'
  | 'validation_error'
  | 'idempotency_conflict'
  | 'rate_limited'
  | 'internal_error';

export class ApiError extends Error {
  status: number;
  code: ErrorCode;
  fields?: Record<string, string>;
  details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, extra?: { fields?: Record<string, string>; details?: unknown }) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = extra?.fields;
    this.details = extra?.details;
  }

  static unauthorized(message = '会话已失效，请重新登录') {
    return new ApiError(401, 'unauthorized', message);
  }
  static forbidden(message = '当前账号无权访问该资源') {
    return new ApiError(403, 'forbidden', message);
  }
  static notFound(message = '找不到该记录') {
    return new ApiError(404, 'not_found', message);
  }
  static conflict(message = '请求与现有数据冲突', details?: unknown) {
    return new ApiError(409, 'conflict', message, { details });
  }
  static versionConflict(current: unknown, message = '该记录已在其他设备更新') {
    return new ApiError(409, 'version_conflict', message, { details: { current } });
  }
  static validation(fields: Record<string, string>, message = '提交内容有误') {
    return new ApiError(422, 'validation_error', message, { fields });
  }
}
