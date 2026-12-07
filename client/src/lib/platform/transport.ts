import { getSessionToken } from './credentials';
import { apiBase, isInstalledApp } from './runtime';

/**
 * 统一传输层。
 *
 * 网页：同域 fetch + Cookie。
 * 安装版：交给受限的 Tauri 原生网络层，携带 Bearer 令牌；不带 Cookie，
 * 也不跟随跨源跳转，避免会话在不同源之间泄漏。
 */
export async function platformFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isInstalledApp) {
    return fetch(url, { ...init, credentials: 'include' });
  }

  const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
  const headers = new Headers(init.headers as HeadersInit | undefined);
  const token = await getSessionToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  return tauriFetch(url, {
    method: init.method || 'GET',
    headers,
    body: init.body as BodyInit | undefined,
    // 断网/域名不可达时尽快失败，界面马上进入离线态
    connectTimeout: 15000,
    maxRedirections: 0,
  });
}

/**
 * 轻量健康检查：判断「网络通、服务端可达」。
 * navigator.onLine 只能说明网卡状态，装成客户端后必须看服务端是否真的应答。
 */
export async function pingApi(): Promise<boolean> {
  const origin = isInstalledApp ? apiBase : window.location.origin;
  try {
    const res = await platformFetch(`${origin}/healthz`, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}
