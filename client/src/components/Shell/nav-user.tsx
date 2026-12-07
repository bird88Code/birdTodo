/**
 * 左下角账户卡：点开看账号、同步状态与设置入口。
 * 视觉按 D3 账户卡重做，数据仍用现有 /auth/me 与同步状态。
 */
import * as React from 'react';
import {
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { useSidebar } from '@/components/ui/sidebar';
import { useApp } from '@/lib/app-context';

export function SyncBadge({ tone = 'default' }: { tone?: 'default' | 'onPrimary' }) {
  const { online, pendingCount, conflicts, syncNow, lastSyncAt } = useApp();
  const label = !online ? '离线' : pendingCount ? `${pendingCount} 项待同步` : '已同步';
  const Icon = !online ? CloudOff : pendingCount ? Loader2 : Cloud;
  const onPrimary = tone === 'onPrimary';
  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      className={
        onPrimary
          ? 'inline-flex items-center gap-1.5 rounded-full border border-white/[0.35] bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/[0.18]'
          : 'inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent'
      }
      title={lastSyncAt ? `上次同步：${new Date(lastSyncAt).toLocaleTimeString()}` : '点击立即同步'}
    >
      <Icon className={`size-3.5 ${pendingCount && online ? 'animate-spin' : ''}`} />
      <span>{label}</span>
      {conflicts.length ? (
        <span className="rounded-full bg-destructive px-1.5 text-destructive-foreground">{conflicts.length}</span>
      ) : null}
      {online && !pendingCount ? <RefreshCw className="size-3 opacity-0" /> : null}
    </button>
  );
}

export function NavUser() {
  const { user, logout, online, pendingCount, conflicts } = useApp();
  const navigate = useNavigate();
  const { isMobile, state } = useSidebar();
  const [open, setOpen] = React.useState(false);
  const collapsed = state === 'collapsed' && !isMobile;
  const initial = (user?.name || user?.email || '?').slice(0, 1).toUpperCase();

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="group/user relative flex items-center gap-1 rounded-xl p-0.5">
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            aria-label="打开账户信息"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#2047bd] text-sm font-semibold text-white shadow-sm">
              {initial}
            </span>
            {!collapsed ? (
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-[13px] font-semibold text-sidebar-foreground">{user?.name || '未登录'}</span>
                <span className="truncate text-[11px] text-sidebar-foreground/60">个人空间</span>
              </span>
            ) : null}
          </button>
        </PopoverTrigger>
        {!collapsed ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 shrink-0 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            aria-label="个人设置"
            title="个人设置"
            onClick={() => go('/settings')}
          >
            <Settings className="size-4" />
          </Button>
        ) : null}
      </div>

      <PopoverContent
        side={isMobile ? 'top' : collapsed ? 'right' : 'top'}
        align="start"
        sideOffset={10}
        className="w-[18rem] rounded-2xl border-border/80 p-0 shadow-xl"
      >
        <div className="p-4 pb-3">
          <div className="flex items-start gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[#2047bd] text-lg font-semibold text-white">
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{user?.name || '未登录'}</p>
              <p className="mt-0.5 break-all text-xs text-muted-foreground">{user?.email}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">个人空间 · 待办、项目与笔记</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
              {online ? <Cloud className="size-3" /> : <CloudOff className="size-3" />}
              {online ? (pendingCount ? `${pendingCount} 项待同步` : '云端已同步') : '当前离线'}
            </span>
            {conflicts.length ? (
              <span className="rounded-full bg-destructive/10 px-2 py-1 text-destructive">{conflicts.length} 项冲突</span>
            ) : null}
            <span className="rounded-full bg-muted px-2 py-1">{user?.timezone || 'Asia/Shanghai'}</span>
          </div>
        </div>
        <Separator />
        <div className="grid gap-1 p-2">
          <button
            type="button"
            className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-accent"
            onClick={() => go('/settings')}
          >
            <Settings className="size-4 text-muted-foreground" /> 个人设置
          </button>
          <button
            type="button"
            className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-accent"
            onClick={() => go('/trash')}
          >
            <Trash2 className="size-4 text-muted-foreground" /> 回收站
          </button>
          <button
            type="button"
            className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-left text-sm text-destructive hover:bg-destructive/10"
            onClick={() => {
              setOpen(false);
              void logout().then(() => navigate('/login'));
            }}
          >
            <LogOut className="size-4" /> 退出登录
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function AccountFooter() {
  return <NavUser />;
}
