import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing,
  CalendarDays,
  CheckCircle2,
  Cloud,
  Copy,
  DatabaseBackup,
  Download,
  HardDrive,
  KeyRound,
  Loader2,
  RefreshCw,
  Sparkles,
  SunMoon,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useApi } from '@/lib/use-api';
import { applyTheme, loadTheme, saveTheme, type Theme } from '@/lib/theme';
import { downloadFromApi, pickImportFile } from '@/lib/platform/files';
import { notificationPermission, showTestNotification } from '@/lib/platform/reminders';
import { buildId, channel, isInstalledApp, mcpEndpoint, platform } from '@/lib/platform/runtime';

const TIMEZONES = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
];

function SectionCard({
  icon: Icon,
  title,
  description,
  children,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Icon className="mt-0.5 size-4 text-muted-foreground" />
          <div>
            <h2 className="text-sm font-medium">{title}</h2>
            {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
          </div>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function fmtTime(value?: string | null) {
  return value ? new Date(value).toLocaleString('zh-CN') : '—';
}

/** 版本与构建标识：安装版能直接核对发布清单。 */
function BuildSection() {
  const [info, setInfo] = React.useState<{
    version: string;
    buildId: string;
    apiBase: string;
    platform: string;
    credentialBackend: string;
  } | null>(null);

  React.useEffect(() => {
    if (!isInstalledApp) {
      setInfo({ version: 'web', buildId, apiBase: window.location.origin, platform: 'web', credentialBackend: 'cookie' });
      return;
    }
    let alive = true;
    import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<any>('runtime_info'))
      .then((value) => {
        if (alive) setInfo(value);
      })
      .catch(() => {
        /* 取不到就显示构建常量 */
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <SectionCard
      icon={HardDrive}
      title="版本与构建"
      description="发布清单里记录的前端摘要、版本和渠道，可以和这里逐项核对。"
    >
      <dl className="grid gap-1.5 text-xs sm:grid-cols-[120px_1fr]">
        <dt className="text-muted-foreground">版本</dt>
        <dd className="font-mono">{info?.version ?? '—'}</dd>
        <dt className="text-muted-foreground">构建标识</dt>
        <dd className="break-all font-mono">{info?.buildId ?? buildId}</dd>
        <dt className="text-muted-foreground">渠道</dt>
        <dd className="font-mono">{channel}</dd>
        <dt className="text-muted-foreground">接口地址</dt>
        <dd className="break-all font-mono">{info?.apiBase || (isInstalledApp ? '—' : window.location.origin)}</dd>
        <dt className="text-muted-foreground">运行平台</dt>
        <dd className="font-mono">{info?.platform ?? platform}</dd>
        <dt className="text-muted-foreground">凭据存储</dt>
        <dd className="font-mono">{info?.credentialBackend ?? '—'}</dd>
      </dl>
    </SectionCard>
  );
}

export function SettingsPage() {
  const { user } = useApp();
  const summaryRes = useApi<Record<string, number>>('/auth/summary', undefined, []);
  const backupRes = useApi<any>('/backup/status', undefined, []);
  const statusRes = useApi<any>('/status', undefined, []);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 py-2">
      <header>
        <h1 className="text-xl font-semibold">账号与设置</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          电脑和手机共用同一个账号与同一套数据；所有写入都走同一个同步接口。
        </p>
      </header>

      <ProfileSection />
      <AppearanceSection />
      <PasswordSection />
      <AiSection />
      <NotificationSection status={statusRes.data} />
      <CalendarSection />
      <DataSection
        counts={summaryRes.data}
        backup={backupRes.data}
        onRefresh={() => {
          summaryRes.reload();
          backupRes.reload();
        }}
      />

      <BuildSection />

      <section className="rounded-xl border bg-card p-4 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span>服务器时间：{statusRes.data?.time ? fmtTime(statusRes.data.time) : '—'}</span>
          <span>账号时区：{statusRes.data?.timezone || user?.timezone}</span>
          <span>推送：{statusRes.data?.pushConfigured ? '已配置 VAPID' : '未配置（站内提醒仍可用）'}</span>
          <span>调度：{statusRes.data?.schedulerEnabled ? '运行中' : '关闭'}</span>
          <Link to="/trash" className="inline-flex items-center gap-1 underline underline-offset-2">
            <Trash2 className="size-3.5" /> 回收站
          </Link>
        </div>
      </section>
    </div>
  );
}

function ProfileSection() {
  const { user, reloadUser, toast } = useApp();
  const [name, setName] = React.useState(user?.name || '');
  const [timezone, setTimezone] = React.useState(user?.timezone || 'Asia/Shanghai');
  const [weekStart, setWeekStart] = React.useState(String(user?.weekStart ?? 1));
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setTimezone(user.timezone || 'Asia/Shanghai');
    setWeekStart(String(user.weekStart ?? 1));
  }, [user]);

  const save = async () => {
    setBusy(true);
    try {
      await api.patch('/auth/me', { name, timezone, weekStart: Number(weekStart) });
      await reloadUser();
      toast({ title: '资料已更新', description: '今天与日历会按新的时区和周起始日重算', tone: 'success' });
    } catch (err: any) {
      toast({ title: '保存失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard icon={UserRound} title="个人资料" description="时区决定「今天」的边界，周起始日决定日历的一周从哪天开始。">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="settings-name">称呼</Label>
          <Input id="settings-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>邮箱</Label>
          <Input value={user?.email || ''} disabled />
        </div>
        <div className="space-y-1.5">
          <Label>时区</Label>
          <Select value={timezone} onValueChange={setTimezone}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from(new Set([timezone, ...TIMEZONES])).map((tz) => (
                <SelectItem key={tz} value={tz}>
                  {tz}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>一周从哪天开始</Label>
          <Select value={weekStart} onValueChange={setWeekStart}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">周一</SelectItem>
              <SelectItem value="0">周日</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" onClick={save} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null} 保存资料
        </Button>
      </div>
    </SectionCard>
  );
}

function AppearanceSection() {
  const [theme, setTheme] = React.useState<Theme>(() => loadTheme());

  const change = (value: Theme) => {
    setTheme(value);
    saveTheme(value);
    applyTheme(value);
  };

  return (
    <SectionCard icon={SunMoon} title="外观" description="明暗主题只存在本机浏览器里，不随账号同步。">
      <div className="space-y-1.5">
        <Label>主题</Label>
        <Select value={theme} onValueChange={(v) => change(v as Theme)}>
          <SelectTrigger className="sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="system">跟随系统</SelectItem>
            <SelectItem value="light">浅色</SelectItem>
            <SelectItem value="dark">深色</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </SectionCard>
  );
}

function PasswordSection() {
  const { toast } = useApp();
  const [current, setCurrent] = React.useState('');
  const [next, setNext] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/auth/password', { current, next });
      setCurrent('');
      setNext('');
      toast({ title: '密码已修改', description: '其他设备上的旧会话会在下次请求时失效', tone: 'success' });
    } catch (err: any) {
      toast({ title: '修改失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard icon={KeyRound} title="密码" description="密码至少 8 位；修改后需要重新登录其他设备。">
      <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={submit}>
        <div className="space-y-1.5">
          <Label htmlFor="pw-current">当前密码</Label>
          <Input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-next">新密码</Label>
          <Input id="pw-next" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </div>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={busy || !current || next.length < 8}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} 修改
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

function AiSection() {
  const { toast } = useApp();
  const tokenRes = useApi<{ active: boolean; createdAt?: string; lastUsedAt?: string | null }>('/ai/token', undefined, []);
  const [token, setToken] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const issue = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ token: string }>('/ai/token');
      setToken(res.token);
      tokenRes.reload();
      toast({ title: 'AI 令牌已生成', description: '只显示这一次，请立即复制保存', tone: 'success' });
    } catch (err: any) {
      toast({ title: '生成失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      await api.del('/ai/token');
      setToken(null);
      tokenRes.reload();
      toast({ title: 'AI 令牌已吊销', tone: 'success' });
    } catch (err: any) {
      toast({ title: '吊销失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast({ title: '已复制', tone: 'success' });
  };

  const endpoint = mcpEndpoint();
  const active = tokenRes.data?.active;

  return (
    <SectionCard
      icon={Sparkles}
      title="接入你的 AI"
      description="给 AI 发一个只属于这个账号的令牌，它就能读项目上下文、提交整理草稿、建待办。"
      action={<Badge variant={active ? 'secondary' : 'outline'}>{active ? '已启用' : '未启用'}</Badge>}
    >
      <div className="space-y-3">
        <div className="rounded-lg border bg-muted/30 p-3 text-xs">
          <p className="font-medium">MCP 地址</p>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1">{endpoint}</code>
            <Button size="sm" variant="outline" onClick={() => copy(endpoint)}>
              <Copy className="size-3.5" /> 复制
            </Button>
          </div>
          <p className="mt-2 text-muted-foreground">
            请求头：<code className="rounded bg-background px-1">Authorization: Bearer &lt;AI 令牌&gt;</code>；可用工具：
            list_projects / get_project_context / submit_project_draft / create_task / search。
          </p>
        </div>

        {token ? (
          <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs">
            <p className="font-medium text-emerald-800">新令牌（仅显示一次）</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1">{token}</code>
              <Button size="sm" variant="outline" onClick={() => copy(token)}>
                <Copy className="size-3.5" /> 复制
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={issue} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {active ? '重新生成令牌' : '生成 AI 令牌'}
          </Button>
          {active ? (
            <Button size="sm" variant="outline" className="text-destructive" onClick={revoke} disabled={busy}>
              吊销令牌
            </Button>
          ) : null}
          <span className="text-xs text-muted-foreground">
            最近使用：{tokenRes.data?.lastUsedAt ? fmtTime(tokenRes.data.lastUsedAt) : '—'}
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground">
          AI 提交的草稿只进「待审阅」，不会直接改你的项目；你在项目页勾选后才写回。
        </p>
      </div>
    </SectionCard>
  );
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

function NotificationSection({ status }: { status: any }) {
  // 网页走 Web Push，安装版走系统通知与系统闹钟，两边入口不同但都来自同一份服务端提醒
  return isInstalledApp ? <InstalledReminderSection /> : <WebPushSection status={status} />;
}

function InstalledReminderSection() {
  const { toast, pendingCount } = useApp();
  const res = useApi<{ items: any[] }>('/reminders', { filter: 'upcoming' }, []);
  const [permission, setPermission] = React.useState<'granted' | 'denied' | 'prompt' | 'unsupported'>('prompt');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    void notificationPermission().then(setPermission);
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const ok = await showTestNotification('玄鸟待办', '提醒通道已打通，到点会在这里弹出。');
      setPermission(await notificationPermission());
      toast({
        title: ok ? '系统提醒已开启' : '没有获得通知权限',
        description: ok ? '保持应用运行（可最小化），已同步的提醒会按计划弹出' : '可到系统设置里允许玄鸟待办发送通知',
        tone: ok ? 'success' : 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const upcoming = (res.data?.items ?? []).filter((item) => item.state === 'pending').slice(0, 20);

  return (
    <SectionCard
      icon={BellRing}
      title="提醒与通知"
      description="安装版用系统通知投递已同步的提醒，改期或取消会在下次同步后自动重排。"
      action={<Badge variant="outline">{permission === 'granted' ? '系统通知已授权' : '需要授权'}</Badge>}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={enable} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <BellRing className="size-4" />}
            {permission === 'granted' ? '发一条测试通知' : '开启系统通知'}
          </Button>
          <span className="text-xs text-muted-foreground">权限状态：{permission}</span>
          {pendingCount ? <span className="text-xs text-muted-foreground">待补传操作 {pendingCount} 条</span> : null}
        </div>

        <div>
          <p className="mb-1 text-xs font-medium">接下来要响的提醒</p>
          <ul className="space-y-1 text-xs">
            {upcoming.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1">
                <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                  {item.subjectType === 'task' ? '待办' : '日程'}
                </Badge>
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                <span className="text-muted-foreground">{fmtTime(item.fireAt)}</span>
              </li>
            ))}
            {!upcoming.length ? <li className="text-muted-foreground">还没有待响的提醒。</li> : null}
          </ul>
        </div>

        <p className="text-[11px] text-muted-foreground">
          {platform === 'android'
            ? 'Android 用系统闹钟排期，正常退到后台或锁屏后仍会提醒；被系统「强行停止」后需重新打开应用。'
            : 'Windows 在应用运行或最小化时提醒；关掉进程后不会补发，重新打开应用会重新同步计划。'}
        </p>
      </div>
    </SectionCard>
  );
}

function WebPushSection({ status }: { status: any }) {
  const { toast } = useApp();
  const subsRes = useApi<{ items: { uid: string; endpoint: string; deviceLabel: string; lastSeenAt: string }[] }>(
    '/push/subscriptions',
    undefined,
    []
  );
  const [busy, setBusy] = React.useState(false);
  const [permission, setPermission] = React.useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );

  const subscribe = async () => {
    if (!('serviceWorker' in navigator)) {
      toast({ title: '当前浏览器不支持通知', tone: 'error' });
      return;
    }
    setBusy(true);
    try {
      const keyRes = await api.get<{ publicKey: string | null }>('/push/key');
      if (!keyRes.publicKey) {
        toast({ title: '服务端还没配置推送密钥', description: '在 .env 里设置 VAPID 公钥/私钥后重启服务', tone: 'error' });
        return;
      }
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        toast({ title: '未授权通知', description: '浏览器拒绝了通知权限，可在站点设置里重新允许', tone: 'error' });
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        toast({
          title: '还没装成 PWA',
          description: '用生产构建打开，或在手机上「添加到主屏幕」后再开启通知',
          tone: 'error',
        });
        return;
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
      });
      const json = subscription.toJSON();
      await api.post('/push/subscribe', {
        endpoint: subscription.endpoint,
        keys: json.keys,
        deviceLabel: navigator.userAgent.slice(0, 120),
      });
      subsRes.reload();
      toast({ title: '已在这台设备开启提醒', tone: 'success' });
    } catch (err: any) {
      toast({ title: '开启失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (sub: { uid: string; endpoint: string; deviceLabel: string }) => {
    try {
      await api.post('/push/unsubscribe', { endpoint: sub.endpoint });
      subsRes.reload();
      toast({ title: '已移除该设备', tone: 'success' });
    } catch (err: any) {
      toast({ title: '移除失败', description: err?.message, tone: 'error' });
    }
  };

  return (
    <SectionCard
      icon={BellRing}
      title="提醒与通知"
      description="电脑和手机各自授权一次；到点提醒由服务端按账号时区触发。"
      action={<Badge variant="outline">{status?.pushConfigured ? 'Web Push 已配置' : '站内提醒'}</Badge>}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={subscribe} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <BellRing className="size-4" />}
            在这台设备开启提醒
          </Button>
          <span className="text-xs text-muted-foreground">
            权限状态：{permission === 'unsupported' ? '浏览器不支持' : permission}
          </span>
        </div>

        <div>
          <p className="mb-1 text-xs font-medium">已授权的设备</p>
          <ul className="space-y-1 text-xs">
            {(subsRes.data?.items ?? []).map((sub) => (
              <li key={sub.uid} className="flex items-center gap-2 rounded border px-2 py-1">
                <span className="min-w-0 flex-1 truncate">{sub.deviceLabel}</span>
                <span className="text-muted-foreground">{fmtTime(sub.lastSeenAt)}</span>
                <Button size="sm" variant="ghost" className="h-6 px-1.5 text-destructive" onClick={() => remove(sub)}>
                  移除
                </Button>
              </li>
            ))}
            {!subsRes.data?.items?.length ? <li className="text-muted-foreground">还没有设备授权。</li> : null}
          </ul>
        </div>

        <p className="text-[11px] text-muted-foreground">
          真机提醒需要在手机上把站点「添加到主屏幕」，再从设置里授权；没有推送权限时，提醒会记成站内提醒，不会丢。
        </p>
      </div>
    </SectionCard>
  );
}

function CalendarSection() {
  const { toast, refreshKey, bumpRefresh } = useApp();
  const feedsRes = useApi<{ items: any[] }>('/calendar/feeds', undefined, [refreshKey]);
  const [name, setName] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [icsBusy, setIcsBusy] = React.useState(false);

  const addFeed = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/calendar/feeds', { name: name.trim() || '外部日历', url: url.trim() });
      setName('');
      setUrl('');
      feedsRes.reload();
      toast({ title: '订阅已添加', description: '首次抓取会在后台进行', tone: 'success' });
    } catch (err: any) {
      toast({ title: '添加失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (feed: any) => {
    try {
      await api.post(`/calendar/feeds/${feed.uid}/refresh`);
      feedsRes.reload();
      toast({ title: '已刷新订阅', description: feed.name, tone: 'success' });
    } catch (err: any) {
      toast({ title: '刷新失败', description: err?.message, tone: 'error' });
    }
  };

  const remove = async (feed: any) => {
    try {
      await api.del(`/calendar/feeds/${feed.uid}`);
      feedsRes.reload();
      toast({ title: '已取消订阅', description: feed.name, tone: 'success' });
    } catch (err: any) {
      toast({ title: '取消失败', description: err?.message, tone: 'error' });
    }
  };

  const importIcs = async (file: File) => {
    setIcsBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api.post<{ created: number; skipped: number }>('/calendar/import', form);
      bumpRefresh();
      toast({
        title: '日程已导入',
        description: `新增 ${res.created ?? 0} 条，跳过重复 ${res.skipped ?? 0} 条`,
        tone: 'success',
      });
    } catch (err: any) {
      toast({ title: '导入失败', description: err?.message, tone: 'error' });
    } finally {
      setIcsBusy(false);
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  const pickIcs = async () => {
    const picked = await pickImportFile('.ics,text/calendar');
    if (picked) await importIcs(picked);
  };

  const exportToday = async () => {
    try {
      const result = await downloadFromApi(`/calendar/export?from=${today}&to=${today}`, `birdtodo-${today}.ics`);
      if (result.reason === 'cancelled') toast({ title: '已取消保存', tone: 'default' });
      else if (result.saved) toast({ title: '日程已导出', description: result.path, tone: 'success' });
    } catch (err: any) {
      toast({ title: '导出失败', description: err?.message, tone: 'error' });
    }
  };

  return (
    <SectionCard icon={CalendarDays} title="日历订阅与 ICS" description="把外部日历订阅进来，或把玄鸟待办的日程导出成 .ics。">
      <div className="space-y-3">
        <form className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]" onSubmit={addFeed}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="订阅名称（例如 公司日历）" />
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/calendar.ics" />
          <Button type="submit" size="sm" disabled={busy || !url.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} 添加
          </Button>
        </form>

        <ul className="space-y-1 text-xs">
          {(feedsRes.data?.items ?? []).map((feed) => (
            <li key={feed.uid} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate">{feed.name}</span>
              <Badge variant={feed.lastStatus === 'ok' ? 'secondary' : 'outline'} className="h-4 px-1 text-[10px]">
                {feed.lastStatus || '待抓取'}
              </Badge>
              <span className="text-muted-foreground">{feed.lastFetchedAt ? fmtTime(feed.lastFetchedAt) : '未抓取'}</span>
              <Button size="sm" variant="ghost" className="h-6 px-1.5" onClick={() => refresh(feed)}>
                <RefreshCw className="size-3" />
              </Button>
              <Button size="sm" variant="ghost" className="h-6 px-1.5 text-destructive" onClick={() => remove(feed)}>
                <Trash2 className="size-3" />
              </Button>
            </li>
          ))}
          {!feedsRes.data?.items?.length ? <li className="text-muted-foreground">还没有外部订阅。</li> : null}
        </ul>

        <Separator />

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={pickIcs} disabled={icsBusy}>
            {icsBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            导入 .ics 文件
          </Button>
          <Button size="sm" variant="outline" onClick={exportToday}>
            <Download className="size-3.5" /> 导出今天的日程
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}

function DataSection({
  counts,
  backup,
  onRefresh,
}: {
  counts?: Record<string, number> | null;
  backup: any;
  onRefresh: () => void;
}) {
  const { toast } = useApp();
  const [exporting, setExporting] = React.useState<string | null>(null);
  const [exportJob, setExportJob] = React.useState<{ uid: string; filename: string } | null>(null);
  const [importKind, setImportKind] = React.useState('tasks_csv');
  const [importText, setImportText] = React.useState('');
  const [preview, setPreview] = React.useState<{ jobUid: string; preview: any } | null>(null);
  const [applied, setApplied] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);

  const startExport = async (kind: string) => {
    setExporting(kind);
    try {
      const res = await api.post<{ uid: string; filename: string }>('/exports', { kind });
      setExportJob({ uid: res.uid, filename: res.filename });
      onRefresh();
      toast({ title: '导出已生成', description: res.filename, tone: 'success' });
    } catch (err: any) {
      toast({ title: '导出失败', description: err?.message, tone: 'error' });
    } finally {
      setExporting(null);
    }
  };

  const previewImport = async (file?: File) => {
    setBusy(true);
    setApplied(null);
    try {
      const form = new FormData();
      form.append('kind', importKind);
      if (file) form.append('file', file);
      else form.append('content', importText);
      const res = await api.post<{ jobUid: string; preview: any }>('/imports', form);
      setPreview(res);
    } catch (err: any) {
      toast({ title: '预览失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const applyImport = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const res = await api.post<any>(`/imports/${preview.jobUid}/apply`);
      setApplied(res);
      onRefresh();
      toast({
        title: res.alreadyApplied ? '这批数据之前已导入过' : '导入完成',
        description: res.alreadyApplied ? '不会重复写入' : '任务与资料已写入',
        tone: 'success',
      });
    } catch (err: any) {
      toast({ title: '导入失败', description: err?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const saveExport = async () => {
    if (!exportJob) return;
    try {
      const result = await downloadFromApi(`/exports/${exportJob.uid}/download`, exportJob.filename);
      if (result.reason === 'cancelled') toast({ title: '已取消保存', tone: 'default' });
      else if (result.saved) toast({ title: '已保存', description: result.path, tone: 'success' });
    } catch (err: any) {
      toast({ title: '下载失败', description: err?.message, tone: 'error' });
    }
  };

  const pickImport = async () => {
    const file = await pickImportFile();
    if (file) await previewImport(file);
  };

  return (
    <SectionCard icon={DatabaseBackup} title="导出、导入与备份" description="整套数据都在这个服务里；导出的 JSON 就是完整备份，可以原样导回。">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 text-xs">
          {counts
            ? Object.entries(counts).map(([key, value]) => (
                <span key={key} className="rounded-full border px-2 py-0.5">
                  {key}: <strong>{value}</strong>
                </span>
              ))
            : null}
        </div>

        <div>
          <p className="mb-1 text-xs font-medium">导出</p>
          <div className="flex flex-wrap gap-2">
            {[
              { kind: 'workspace_json', label: '完整备份 JSON' },
              { kind: 'workspace_zip', label: '完整备份 ZIP（含附件）' },
              { kind: 'tasks_csv', label: '全部待办 CSV' },
              { kind: 'calendar_ics', label: '近 30 天日程 ICS' },
            ].map((item) => (
              <Button
                key={item.kind}
                size="sm"
                variant="outline"
                onClick={() => startExport(item.kind)}
                disabled={exporting === item.kind}
              >
                {exporting === item.kind ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                {item.label}
              </Button>
            ))}
            {exportJob ? (
              <Button size="sm" onClick={saveExport}>
                <Download className="size-4" /> 下载 {exportJob.filename}
              </Button>
            ) : null}
          </div>
        </div>

        <Separator />

        <div>
          <p className="mb-1 text-xs font-medium">导入</p>
          <div className="grid gap-2 sm:grid-cols-[160px_auto_1fr]">
            <Select value={importKind} onValueChange={setImportKind}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tasks_csv">待办 CSV</SelectItem>
                <SelectItem value="notes_md">资料 Markdown</SelectItem>
                <SelectItem value="workspace_json">玄鸟待办备份 JSON</SelectItem>
                <SelectItem value="events_ics">日程 ICS</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={pickImport} disabled={busy}>
              <Upload className="size-3.5" /> 选文件
            </Button>
            <Button size="sm" variant="outline" onClick={() => previewImport()} disabled={busy || !importText.trim()}>
              预览文本
            </Button>
          </div>
          <Textarea
            rows={4}
            className="mt-2 font-mono text-xs"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="也可以直接粘贴 CSV / Markdown / JSON 内容，先预览再决定是否写入。"
          />

          {preview ? (
            <div className="mt-2 rounded-lg border bg-muted/30 p-3 text-xs">
              <p className="font-medium">
                预览：{preview.preview.kind} · 可导入 {preview.preview.willImport || preview.preview.rows?.length || 0} 条
              </p>
              {preview.preview.kind === 'workspace_json' ? (
                <p className="mt-1 text-muted-foreground">
                  与现有数据比对：预计新建 {preview.preview.willCreate ?? 0} 条，已存在跳过{' '}
                  {preview.preview.willSkip ?? 0} 条。
                </p>
              ) : null}
              {preview.preview.errors?.length ? (
                <p className="mt-1 text-destructive">有 {preview.preview.errors.length} 处需要修正</p>
              ) : null}
              {preview.preview.unknownFields?.length ? (
                <p className="mt-1 text-amber-700 dark:text-amber-400">
                  识别不了的列（导入时会忽略）：{preview.preview.unknownFields.join('、')}
                </p>
              ) : null}
              <ul className="mt-1 max-h-32 space-y-0.5 overflow-auto text-muted-foreground">
                {(preview.preview.rows ?? []).slice(0, 8).map((row: any, index: number) => (
                  <li key={index}>
                    {row.name || row.title || row.uid || `第 ${row.line ?? index + 1} 行`}
                    {row.valid === false ? '（无效）' : ''}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-center gap-2">
                <Button size="sm" onClick={applyImport} disabled={busy}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} 确认导入
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
                  取消
                </Button>
              </div>
              {applied ? (
                <p className="mt-2 text-emerald-700">
                  已写入：{applied.report?.created ?? 0} 条；跳过：{applied.report?.skipped ?? 0} 条
                  {applied.report?.unknownFields?.length
                    ? `；忽略的未知列：${applied.report.unknownFields.join('、')}`
                    : ''}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <Separator />

        <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
          <div className="rounded-lg border p-2.5">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <HardDrive className="size-3.5" /> 备份状态
            </p>
            <p className="mt-1">上次完整备份：{fmtTime(backup?.lastBackupAt)}</p>
            <p>导出目录：{backup?.storage?.exports || '—'}</p>
            <p>备份目录：{backup?.storage?.backups || '—'}</p>
          </div>
          <div className="rounded-lg border p-2.5">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <Cloud className="size-3.5" /> 恢复方式
            </p>
            <p className="mt-1">
              用「玄鸟待办备份 JSON」导入即可；导入前会先预览比对，已存在同源 uid 的记录会被跳过，不会重复写入。数据库层面可用{' '}
              <code>pg_dump</code> / <code>pg_restore</code>，步骤见仓库 docs/DEPLOY.md。
            </p>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}
