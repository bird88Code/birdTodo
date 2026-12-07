/**
 * 运行模式与渠道配置。
 *
 * 网页、Windows、Android 共用同一套页面，这里只回答三件事：
 * 1. 现在跑在哪个壳里（网页 / Windows / Android）；
 * 2. 公共 API 的源（网页同域，安装版读构建时注入的渠道地址）；
 * 3. 路由要用 BrowserRouter 还是 HashRouter。
 */

export type RuntimeKind = 'web' | 'windows' | 'android';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

/** Tauri 注入的运行时标记；网页永远没有。 */
export const isTauri = typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);

function detectRuntime(): RuntimeKind {
  if (!isTauri) return 'web';
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return /android/i.test(ua) ? 'android' : 'windows';
}

export const platform: RuntimeKind = detectRuntime();
export const isInstalledApp = platform !== 'web';
export const isAndroidApp = platform === 'android';
export const isWindowsApp = platform === 'windows';

const FALLBACK_API_BASE = 'https://birdtodo.bird88.cn';

/**
 * 构建时由 scripts/package 注入，和产物一起记录在发布清单里。
 * 安装包缺少有效 HTTPS 地址时构建脚本会直接失败，这里只是兜底。
 */
export const apiBase = (() => {
  const injected = (import.meta.env.VITE_BIRDTOO_API_BASE as string | undefined)?.trim();
  const value = injected || FALLBACK_API_BASE;
  return value.replace(/\/+$/, '');
})();

/** 网页走同域；安装版走渠道配置的 HTTPS 源。 */
export const apiOrigin = isInstalledApp ? apiBase : '';

export const API_PREFIX = '/api/v1/birdtodo';

export const channel = ((import.meta.env.VITE_BIRDTOO_CHANNEL as string | undefined) || 'prod').trim();
export const buildId = ((import.meta.env.VITE_BIRDTOO_BUILD_ID as string | undefined) || 'dev').trim();

/** 安装包里刷新、深链接都靠 hash，避免 WebView 把路径当成不存在的文件。 */
export const routerKind: 'browser' | 'hash' = isInstalledApp ? 'hash' : 'browser';

/** MCP 地址由同一个 API 源派生，避免两处配置漂移。 */
export function mcpEndpoint() {
  const origin = isInstalledApp ? apiBase : window.location.origin;
  return `${origin}/mcp`;
}

export function apiHost() {
  if (!isInstalledApp) return window.location.origin;
  try {
    return new URL(apiBase).host;
  } catch {
    return apiBase;
  }
}
