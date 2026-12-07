import { invoke } from '@tauri-apps/api/core';

import { API_PREFIX, apiOrigin, isAndroidApp, isInstalledApp } from './runtime';
import { platformFetch } from './transport';

const MIME_BY_EXT: Record<string, string> = {
  csv: 'text/csv',
  ics: 'text/calendar',
  json: 'application/json',
  zip: 'application/zip',
  md: 'text/markdown',
  txt: 'text/plain',
};

function mimeFor(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface SaveResult {
  saved: boolean;
  path?: string;
  /** browser：交给浏览器下载；cancelled：用户取消；unsupported：当前平台没有可用的保存方式 */
  reason?: 'browser' | 'cancelled' | 'unsupported';
}

/**
 * 统一下载入口：日历 ICS、CSV、备份 ZIP、资源附件都从这里出去。
 * 网页沿用浏览器下载；安装版先带令牌取字节，再写到用户选定的位置。
 */
export async function downloadFromApi(path: string, suggestedName: string): Promise<SaveResult> {
  const mime = mimeFor(suggestedName);

  if (!isInstalledApp) {
    const link = document.createElement('a');
    link.href = `${API_PREFIX}${path}`;
    link.download = suggestedName;
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return { saved: false, reason: 'browser' };
  }

  const res = await platformFetch(`${apiOrigin}${API_PREFIX}${path}`, { method: 'GET' });
  if (!res.ok) {
    const error = new Error(res.status === 401 ? '会话已失效，请重新登录' : `下载失败（${res.status}）`);
    (error as any).status = res.status;
    throw error;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const dataBase64 = toBase64(bytes);

  if (isAndroidApp) {
    // Android：交给 MediaStore 写进系统「下载」目录，返回 content:// 地址
    const uri = await invoke<string>('save_download', {
      filename: suggestedName,
      mime,
      dataBase64,
    });
    return { saved: true, path: uri };
  }

  const { save } = await import('@tauri-apps/plugin-dialog');
  const target = await save({
    title: '保存到',
    defaultPath: suggestedName,
    filters: [{ name: suggestedName.split('.').pop()?.toUpperCase() ?? '文件', extensions: [suggestedName.split('.').pop() ?? 'bin'] }],
  });
  if (!target) return { saved: false, reason: 'cancelled' };
  const savedPath = await invoke<string>('save_export_file', { path: target, dataBase64 });
  return { saved: true, path: savedPath };
}

function pickViaInput(accept?: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    input.click();
    // 部分 WebView 不触发 cancel 事件，兜底在窗口重新聚焦时收尾
    window.addEventListener(
      'focus',
      () => {
        setTimeout(() => finish(input.files?.[0] ?? null), 800);
      },
      { once: true }
    );
  });
}

/**
 * 选择要导入的文件。
 * Android 上先走系统文件选择器（能拿到 content:// URI），失败再退回原生 input。
 */
export async function pickImportFile(accept?: string): Promise<File | null> {
  if (isAndroidApp) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({ multiple: false, title: '选择要导入的文件' });
      if (!selected || Array.isArray(selected)) return null;
      const { readFile } = await import('@tauri-apps/plugin-fs');
      const data = await readFile(selected);
      const name = decodeURIComponent(selected.split('/').pop() || 'import.txt');
      return new File([data], name);
    } catch {
      return pickViaInput(accept);
    }
  }
  return pickViaInput(accept);
}
