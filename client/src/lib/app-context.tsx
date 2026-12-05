import * as React from 'react';
import { api, onSessionExpired, Project } from './api';
import { countQueue, flushQueue, listConflicts, SyncConflict } from './offline';

export interface ToastMessage {
  id: number;
  title: string;
  description?: string;
  tone: 'default' | 'error' | 'success';
}

interface AppContextValue {
  user: { id: number; email: string; name: string; timezone: string; weekStart: number } | null;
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

export function AppProvider({ children }: { children: React.ReactNode }) {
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

  const toast = React.useCallback((message: Omit<ToastMessage, 'id'>) => {
    const id = toastId.current++;
    setToasts((prev) => [...prev, { ...message, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);
  const dismissToast = React.useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);
  const bumpRefresh = React.useCallback(() => setRefreshKey((k) => k + 1), []);

  const loadMe = React.useCallback(async () => {
    try {
      const res = await api.get<{ user: AppContextValue['user']; today: string }>('/auth/me');
      setUser(res.user);
      setToday(res.today);
    } catch {
      setUser(null);
    }
  }, []);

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

  const syncNow = React.useCallback(async () => {
    if (!user) return;
    const result = await flushQueue(user.id);
    setLastSyncAt(new Date().toISOString());
    await refreshSyncState();
    if (result.processed) bumpRefresh();
    if (result.conflicts) {
      toast({ title: '发现同步冲突', description: '打开同步面板选择保留哪一版', tone: 'error' });
    }
  }, [user, refreshSyncState, bumpRefresh, toast]);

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

  // 前台恢复时按变更游标刷新（此处用轻量刷新触发视图重取）
  React.useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncNow();
        bumpRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncNow();
    }, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [syncNow, bumpRefresh]);

  const login = React.useCallback(
    async (email: string, password: string) => {
      const res = await api.post('/auth/login', { email, password });
      setUser(res.user);
      setToday(res.today || new Date().toISOString().slice(0, 10));
      bumpRefresh();
    },
    [bumpRefresh]
  );

  const register = React.useCallback(
    async (email: string, password: string, name: string) => {
      const res = await api.post('/auth/register', { email, password, name });
      setUser(res.user);
      bumpRefresh();
    },
    [bumpRefresh]
  );

  const logout = React.useCallback(async () => {
    await api.post('/auth/logout');
    setUser(null);
    setPinnedProjects([]);
    setPendingCount(0);
    setConflicts([]);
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
