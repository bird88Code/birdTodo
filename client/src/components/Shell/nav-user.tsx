/**
 * 改编自 shadcn/ui sidebar-07 的 components/nav-user.tsx 与 team-switcher.tsx
 * 源码：github.com/shadcn-ui/ui @ f171c8ffcd10316e1133fc176d5c67cbe862c03c
 * 许可证：MIT（见 THIRD_PARTY_NOTICES.md）
 * 改动：把示例账号与团队数据换成真实账号、同步状态与设置入口。
 */
import { ChevronsUpDown, Cloud, CloudOff, Loader2, LogOut, Settings, Trash2, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { useApp } from '@/lib/app-context';

export function WorkspaceSwitcher() {
  const { user, pendingCount, online } = useApp();
  const navigate = useNavigate();
  const { isMobile } = useSidebar();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <span className="text-sm font-semibold">台</span>
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">副业工作台</span>
                <span className="truncate text-xs text-muted-foreground">
                  {online ? (pendingCount ? `${pendingCount} 项待同步` : '已同步') : '离线'}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="start"
            sideOffset={4}
          >
            <div className="px-2 py-1.5 text-xs text-muted-foreground">{user?.email}</div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/settings')}>
              <Settings className="size-4" />
              设置
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/trash')}>
              <Trash2 className="size-4" />
              回收站
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function SyncBadge() {
  const { online, pendingCount, conflicts, syncNow, lastSyncAt } = useApp();
  const label = !online ? '离线' : pendingCount ? `${pendingCount} 项待同步` : '已同步';
  const Icon = !online ? CloudOff : pendingCount ? Loader2 : Cloud;
  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent"
      title={lastSyncAt ? `上次同步：${new Date(lastSyncAt).toLocaleTimeString()}` : '点击立即同步'}
    >
      <Icon className={`size-3.5 ${pendingCount && online ? 'animate-spin' : ''}`} />
      <span>{label}</span>
      {conflicts.length ? <span className="rounded-full bg-destructive px-1.5 text-destructive-foreground">{conflicts.length}</span> : null}
      {online && !pendingCount ? <RefreshCw className="size-3 opacity-0" /> : null}
    </button>
  );
}

export function NavUser() {
  const { user, logout } = useApp();
  const navigate = useNavigate();
  const { isMobile } = useSidebar();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={user?.name || '账号'}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-full bg-muted text-sm font-medium">
                {(user?.name || user?.email || '?').slice(0, 1).toUpperCase()}
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">{user?.name || '未登录'}</span>
                <span className="truncate text-xs text-muted-foreground">{user?.email}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg" side={isMobile ? 'bottom' : 'right'} align="end" sideOffset={4}>
            <DropdownMenuItem onSelect={() => navigate('/settings')}>
              <Settings className="size-4" />
              账号与设置
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                void logout().then(() => navigate('/login'));
              }}
            >
              <LogOut className="size-4" />
              退出登录
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function AccountFooter() {
  return (
    <>
      <WorkspaceSwitcher />
    </>
  );
}
