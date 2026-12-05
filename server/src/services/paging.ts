import { config } from '../config';

export function pageSize(requested?: number | string | null): number {
  const fallback = config.limits.pageSize;
  const value = typeof requested === 'string' ? Number(requested) : requested;
  if (!value || Number.isNaN(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), 200);
}

export function parseCursor(cursor?: string | null): number | null {
  if (!cursor) return null;
  const value = Number(cursor);
  return Number.isFinite(value) ? value : null;
}
