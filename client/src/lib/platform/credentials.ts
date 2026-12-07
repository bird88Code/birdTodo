import { invoke } from '@tauri-apps/api/core';

import { apiBase, isInstalledApp } from './runtime';

/**
 * 会话令牌只存在系统保护的凭据存储里：
 * - Windows：当前用户 DPAPI 加密后写入应用数据目录；
 * - Android：Android Keystore 里的 AES-GCM 密钥加密后写入应用私有目录。
 *
 * 键名带上 API 源，切换环境不会串号；令牌不进 localStorage、不进 URL、不打日志。
 */
export const credentialKey = `session-token:${apiBase}`;

let cached: string | null | undefined;

export async function getSessionToken(): Promise<string | null> {
  if (!isInstalledApp) return null;
  if (cached !== undefined) return cached;
  try {
    cached = (await invoke<string | null>('credential_get', { key: credentialKey })) ?? null;
  } catch {
    cached = null;
  }
  return cached;
}

export async function setSessionToken(token: string | null): Promise<void> {
  if (!isInstalledApp) return;
  cached = token;
  try {
    if (token) await invoke('credential_set', { key: credentialKey, value: token });
    else await invoke('credential_delete', { key: credentialKey });
  } catch {
    /* 写凭据失败不影响本次会话，下次启动需要重新登录 */
  }
}

export async function clearSessionToken(): Promise<void> {
  await setSessionToken(null);
}
