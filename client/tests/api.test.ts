// @vitest-environment jsdom
/**
 * 前端 API 封装单测（AC-09 / AC-10 的客户端侧）。
 * mock 全局 fetch，验证 URL 拼接、查询串过滤、方法/请求体、401 会话失效、
 * 离线错误与非 2xx 的 ApiError 结构。不需要数据库。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, apiFetch, onSessionExpired } from '../src/lib/api';

function jsonResponse(status: number, body: unknown = null) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body == null ? '' : JSON.stringify(body)),
  };
}

describe('apiFetch（前端 API 封装）', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    onSessionExpired(() => undefined); // 还原为空处理器
  });

  it('GET 请求把 query 里非空参数拼进 URL，跳过 undefined/null/空串', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }));
    const res = await apiFetch('/tasks', { query: { status: 'open', tag: '', empty: undefined, zero: 0 } });
    expect(res).toEqual({ ok: true });
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe(`${window.location.origin}/api/v1/workbench/tasks`);
    expect(url.searchParams.get('status')).toBe('open');
    expect(url.searchParams.get('zero')).toBe('0'); // 0 是有效值，不过滤
    expect(url.searchParams.has('tag')).toBe(false);
    expect(url.searchParams.has('empty')).toBe(false);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'include' });
  });

  it('带 body 的请求默认 POST 并序列化 JSON', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { uid: 't1' }));
    await api.post('/tasks', { name: '写周报' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ name: '写周报' });
  });

  it('FormData 不设置 Content-Type（交给浏览器带 boundary）', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    const form = new FormData();
    form.append('kind', 'tasks_csv');
    await api.post('/imports', form);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({});
    expect(init.body).toBe(form);
  });

  it('非 2xx 抛 ApiError，携带状态码、code 与字段级错误', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { code: 'conflict', message: '已被别人改过', fields: { baseRevision: '过期' } })
    );
    const err = await api.get('/tasks').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.status).toBe(409);
    expect(apiErr.code).toBe('conflict');
    expect(apiErr.fields).toEqual({ baseRevision: '过期' });
  });

  it('401 触发会话失效回调并抛 401 错误', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401));
    let expired = false;
    onSessionExpired(() => {
      expired = true;
    });
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(expired).toBe(true);
  });

  it('网络异常（fetch reject）抛 offline 错误，状态码 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.get('/tasks')).rejects.toMatchObject({ status: 0, code: 'offline' });
  });

  it('204 无内容返回 null', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204, text: async () => '' });
    expect(await api.del('/tasks/t1')).toBeNull();
  });

  it('非 JSON 响应体按原文返回', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => 'plain text' });
    expect(await api.get('/misc')).toBe('plain text');
  });
});
