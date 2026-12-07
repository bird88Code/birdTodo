import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, consumeCacheFlag } from './api';

export interface UseApiState<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  fromCache: boolean;
  reload: () => Promise<T | null>;
}

/**
 * 只读请求：首次加载、依赖变化后刷新；缓存命中时标记来源，
 * 与「离线缓存」显示区分（接口层注入 X-BirdTodo-Cache 时由 fetch 包装识别）。
 */
export function useApi<T = any>(
  path: string | null,
  query?: Record<string, unknown>,
  deps: unknown[] = []
): UseApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [fromCache, setFromCache] = useState(false);
  const queryKey = query ? JSON.stringify(query) : '';
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!path) return null;
    setLoading(true);
    try {
      const result = await api.get<T>(path, query);
      if (mounted.current) {
        setData(result);
        setError(null);
        setFromCache(consumeCacheFlag());
      }
      return result;
    } catch (err: any) {
      if (mounted.current) {
        setError(err instanceof ApiError ? err : new ApiError(0, { code: 'error', message: String(err?.message || err) }));
        setFromCache(err?.code === 'offline' || err?.fromCache === true);
      }
      return null;
    } finally {
      if (mounted.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, queryKey, ...deps]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, fromCache, reload: load };
}

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
