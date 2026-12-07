import * as React from 'react';
import { useNavigate } from 'react-router-dom';

import { api, onSessionExpired, Project } from './api';
import { clearCacheScope, setCacheScope } from './platform/cache';
import { clearSessionToken, setSessionToken } from './platform/credentials';
import { apiBase, isInstalledApp } from './platform/runtime';
import {
  clearNativeReminders,
  NativeReminder,
  syncNativeReminders,
  takeOpenedReminder,
} from './platform/reminders';
import { pingApi } from './platform/transport';
import { countQueue, flushQueue, listConflicts, SyncConflict } from './offline';

export interface ToastMessage {
  id: number;
  title: string;
  description?: string;
  tone: 'default' | 'error' | 'success';
}

type AppUser = { id: number; email: string; name: string; timezone: string; weekStart: number };

interface AppContextValue {
  user: AppUser | null;
  loading: boolean;
  initialised: boolean;
  today: string;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
  online: boolean;
  pendingCount: number;
  conflicts: SyncConflict[];
  syncNow: () => Promise<void>;
  lastSyncAt: string | null;
  refreshKey: number;
  bumpRefresh: () => void;
  toasts: ToastMessage[];
  toast: (message: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: number) => void;
  pinnedProjects: Project[];
  reloadPinned: () => Promise<void>;
  setPinnedProjects: (p: Project[]) => void;
}

const AppContext = React.createContext<AppContextValue | null>(null);

export function useApp() {
  const ctx = React.useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}

/** 最近一次在线确认的身份，离线启动时用它进入只读模式（按 API 环境隔离）。 */
const LAST_ACCOUNT_KEY = `birdtodo.lastAccount:${apiBase}`;

interface LastAccount {
  user: AppUser;
  today: string;
  savedAt: string;
}

function rememberAccount(user: AppUser, today: string) {
  try {
    const payload: LastAccount = { user, today, savedAt: new Date().toISOString() };
    localStorage.setItem(LAST_ACCOUNT_KEY, JSON.stringify(payload));
  } catch {
    /* 存储不可用时忽略 */
  }
}

function recallAccount(): LastAccount | null {
  try {
    const raw = localStorage.getItem(LAST_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastAccount;
    return parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

function forgetAccount() {
  try {
    localStorage.removeItem(LAST_ACCOUNT_KEY);
  } catch {
    /* 忽略 */
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = React.useState<AppContextValue['user']>(null);
  const [loading, setLoading] = React.useState(true);
  const [initialised, setInitialised] = React.useState(false);
  const [today, setToday] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [online, setOnline] = React.useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pendingCount, setPendingCount] = React.useState(0);
  const [conflicts, setConflicts] = React.useState<SyncConflict[]>([]);
  const [lastSyncAt, setLastSyncAt] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [toasts, setToasts] = React.useState<ToastMessage[]>([]);
  const [pinnedProjects, setPinnedProjects] = React.useState<Project[]>([]);
  const toastId = React.useRef(1);
  /** 已排期的提醒，通知被点时用来还原目标类型和日期 */
  const reminderPlans = React.useRef(new Map<string, NativeReminder>());

  const toast = React.useCallback((message: Omit<ToastMessage, 'id'>) => {
    const id = toastId.current++;
    setToasts((prev) => [...prev, { ...message, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);
  const dismissToast = React.useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);
  const bumpRefresh = React.useCallback(() => setRefreshKey((k) => k + 1), []);

  const adoptUser = React.useCallback((next: AppUser, nextToday?: string) => {
    setUser(next);
    setCacheScope(`${apiBase}|${next.id}`);
    if (nextToday) setToday(nextToday);
    rememberAccount(next, nextToday ?? new Date().toISOString().slice(0, 10));
  }, []);

  const loadMe = React.useCallback(async () => {
    try {
      const res = await api.get<{ user: AppUser; today: string }>('/auth/me');
      adoptUser(res.user, res.today);
      setOnline(true);
    } catch (err: any) {
      // 401 已在接口层清掉令牌；网络不可达时用上次在线确认的身份进入离线模式
      if (err?.status === 401) {
        setUser(null);
        forgetAccount();
        return;
      }
      const cached = recallAccount();
      if (cached) {
        setCacheScope(`${apiBase}|${cached.user.id}`);
        setUser(cached.user);
        setToday(cached.today);
        setOnline(false);
      } else {
        setUser(null);
      }
    }
  }, [adoptUser]);

  const reloadPinned = React.useCallback(async () => {
    try {
      const res = await api.get<{ items: Project[] }>('/projects', { pinnedOnly: true });
      setPinnedProjects(res.items);
    } catch {
      /* 离线时保留上一次的固定项目 */
    }
  }, []);

  const refreshSyncState = React.useCallback(async () => {
    if (!user) return;
    setPendingCount(await countQueue(user.id));
    setConflicts(await listConflicts(user.id));
  }, [user]);

  /** 拉取已同步提醒并整体重排本机计划（服务端取消的会随之撤销）。 */
  const syncReminders = React.useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get<{
        items: { subjectType: 'task' | 'event'; subjectUid: string; fireAt: string; title: string; body?: string }[];
      }>('/reminders', { filter: 'upcoming' });
      const seen = new Set<string>();
      const plans = new Map<string, NativeReminder>();
      const now = Date.now();
      for (const item of res.items ?? []) {
        // 同一事项在多台设备上各有一条投递记录，本机只排一次
        const id = `${item.subjectType}:${item.subjectUid}:${item.fireAt}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const fireAt = new Date(item.fireAt).getTime();
        if (!Number.isFinite(fireAt) || fireAt < now - 60_000) continue;
        plans.set(id, {
          id,
          subjectType: item.subjectType,
          subjectUid: item.subjectUid,
          fireAt: item.fireAt,
          title: item.title,
          body: item.body || '',
        });
      }
      reminderPlans.current = plans;
      await syncNativeReminders([...plans.values()]);
    } catch {
      /* 提醒排期失败不阻塞主流程 */
    }
  }, [user]);

  const syncNow = React.useCallback(async () => {
    if (!user) return;
    const result = await flushQueue(user.id);
    setLastSyncAt(new Date().toISOString());
    await refreshSyncState();
    if (result.processed) bumpRefresh();
    if (result.conflicts) {
      toast({ title: '发现同步冲突', description: '打开同步面板选择保留哪一版', tone: 'error' });
    }
    const reachable = await pingApi();
    setOnline(reachable);
    if (reachable) void syncReminders();
  }, [user, refreshSyncState, bumpRefresh, toast, syncReminders]);

  React.useEffect(() => {
    (async () => {
      await loadMe();
      setInitialised(true);
      setLoading(false);
    })();
  }, [loadMe]);

  React.useEffect(() => {
    onSessionExpired(() => {
      setUser(null);
      forgetAccount();
      void clearNativeReminders();
    });
  }, []);

  React.useEffect(() => {
    if (!user) return;
    void reloadPinned();
    void refreshSyncState();
    void syncNow();
  }, [user, reloadPinned, refreshSyncState, syncNow]);

  React.useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void syncNow();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncNow]);

  // 前台恢复时按变更游标刷新（此处用轻量刷新触发视图重取），并检查有没有待导航的提醒
  React.useEffect(() => {
    const checkOpened = async () => {
      if (!user) return;
      const target = await takeOpenedReminder();
      if (!target) return;
      const plan = reminderPlans.current.get(target);
      const [type, uid] = plan ? [plan.subjectType, plan.subjectUid] : target.split(':');
      if (type === 'task' && uid) {
        navigate(`/task/${uid}`);
      } else if (type === 'event') {
        const at = plan?.fireAt ?? target.split(':').slice(2).join(':');
        navigate(`/calendar?date=${(at || '').slice(0, 10)}`);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncNow();
        bumpRefresh();
        void checkOpened();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', () => void checkOpened());
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncNow();
    }, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [syncNow, bumpRefresh, user, navigate]);

  const login = React.useCallback(
    async (email: string, password: string) => {
      const res = await api.post<{ user: AppUser; token: string; today?: string }>('/auth/login', { email, password });
      await setSessionToken(res.token);
      adoptUser(res.user, res.today);
      bumpRefresh();
    },
    [adoptUser, bumpRefresh]
  );

  const register = React.useCallback(
    async (email: string, password: string, name: string) => {
      const res = await api.post<{ user: AppUser; token: string; today?: string }>('/auth/register', { email, password, name });
      await setSessionToken(res.token);
      adoptUser(res.user, res.today);
      bumpRefresh();
    },
    [adoptUser, bumpRefresh]
  );

  const logout = React.useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* 离线退出也要清掉本地会话 */
    }
    await clearCacheScope();
    await clearSessionToken();
    forgetAccount();
    setUser(null);
    setPinnedProjects([]);
    setPendingCount(0);
    setConflicts([]);
    reminderPlans.current = new Map();
    await clearNativeReminders();
  }, []);

  const value: AppContextValue = {
    user,
    loading,
    initialised,
    today,
    login,
    register,
    logout,
    reloadUser: loadMe,
    online,
    pendingCount,
    conflicts,
    syncNow,
    lastSyncAt,
    refreshKey,
    bumpRefresh,
    toasts,
    toast,
    dismissToast,
    pinnedProjects,
    reloadPinned,
    setPinnedProjects,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** 安装版启动时用于展示渠道信息 */
export const appMeta = { apiBase, isInstalledApp };
