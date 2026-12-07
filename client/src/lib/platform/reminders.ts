import { invoke } from '@tauri-apps/api/core';

import { isInstalledApp } from './runtime';

export interface NativeReminder {
  id: string;
  subjectType: 'task' | 'event';
  subjectUid: string;
  fireAt: string;
  title: string;
  body: string;
}

/**
 * 把「已同步提醒」交给系统：Windows 用常驻线程弹系统通知，
 * Android 用 AlarmManager 排期（锁屏和后台也能响）。
 * 每次传入完整清单，宿主侧整体覆盖，服务端取消的计划自然消失。
 */
export async function syncNativeReminders(items: NativeReminder[]): Promise<void> {
  if (!isInstalledApp) return;
  try {
    await invoke('reminder_sync', { items });
  } catch {
    /* 宿主侧排期失败不应该影响页面 */
  }
}

export async function clearNativeReminders(): Promise<void> {
  if (!isInstalledApp) return;
  try {
    await invoke('reminder_clear');
  } catch {
    /* 忽略 */
  }
}

/** 取走通知点击后等待导航的目标（任务或日程 uid，只返回一次）。 */
export async function takeOpenedReminder(): Promise<string | null> {
  if (!isInstalledApp) return null;
  try {
    return (await invoke<string | null>('reminder_take_opened')) ?? null;
  } catch {
    return null;
  }
}

export async function notificationPermission(): Promise<'granted' | 'denied' | 'prompt' | 'unsupported'> {
  if (!isInstalledApp) {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission as 'granted' | 'denied' | 'prompt';
  }
  try {
    const { isPermissionGranted, requestPermission } = await import('@tauri-apps/plugin-notification');
    if (await isPermissionGranted()) return 'granted';
    const result = await requestPermission();
    return result === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  const state = await notificationPermission();
  return state === 'granted';
}

/** 应用内测试通知，验收时用来确认系统通道是否打通。 */
export async function showTestNotification(title: string, body: string): Promise<boolean> {
  if (!isInstalledApp) return false;
  try {
    const { sendNotification } = await import('@tauri-apps/plugin-notification');
    const granted = await requestNotificationPermission();
    if (!granted) return false;
    sendNotification({ title, body });
    return true;
  } catch {
    return false;
  }
}
