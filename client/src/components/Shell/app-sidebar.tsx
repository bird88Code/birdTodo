/**
 * 改编自 shadcn/ui sidebar-07 的 components/app-sidebar.tsx 与 page.tsx
 * 源码：github.com/shadcn-ui/ui @ f171c8ffcd10316e1133fc176d5c67cbe862c03c
 * 许可证：MIT（见 THIRD_PARTY_NOTICES.md）
 * 改动：
 *  - 示例数据换成四个主入口（今天 / 日历 / 灵感 / 项目）与「全部待办」子入口
 *  - 固定项目来自账号数据，可取消固定
 *  - 保留 SidebarProvider / SidebarInset / collapsible="icon" 结构与折叠行为
 */
import * as React from 'react';
import { CalendarDays, FolderKanban, Lightbulb, Sun } from 'lucide-react';
import { Outlet, useNavigate } from 'react-router-dom';

import { NavMain, type NavMainItem } from './nav-main';
import { NavProjects } from './nav-projects';
import { NavUser } from './nav-user';
import { AppHeader } from './app-header';
import { MobileNav } from './mobile-nav';
import { GlobalAdd } from './global-add';
import { SyncPanel } from './sync-panel';
import { ScrollMemory } from './scroll-memory';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { Toaster } from './toaster';
import { useApp } from '@/lib/app-context';
import { api } from '@/lib/api';

const navMain: NavMainItem[] = [
  {
    title: '今天',
    url: '/today',
    icon: Sun,
    match: (path) => path === '/today' || path.startsWith('/today/'),
    items: [{ title: '全部待办', url: '/tasks' }],
  },
  { title: '日历', url: '/calendar', icon: CalendarDays, match: (path) => path.startsWith('/calendar') },
  { title: '灵感', url: '/inbox', icon: Lightbulb, match: (path) => path.startsWith('/inbox') || path.startsWith('/ideas') },
  {
    title: '项目',
    url: '/projects',
    icon: FolderKanban,
    match: (path) => path.startsWith('/projects') || path.startsWith('/project/'),
  },
];

function readSidebarCookie(defaultOpen = true) {
  if (typeof document === 'undefined') return defaultOpen;
  const match = document.cookie.match(/(?:^|;\s*)sidebar_state=(true|false)/);
  return match ? match[1] === 'true' : defaultOpen;
}

export function AppShell() {
  const { pinnedProjects, reloadPinned, toast } = useApp();
  const [defaultOpen] = React.useState(() => readSidebarCookie(true));

  const unpin = React.useCallback(
    async (project: { uid: string; name: string }) => {
      try {
        await api.post(`/projects/${project.uid}/pin`, { pinned: false });
        await reloadPinned();
        toast({ title: '已取消固定', description: project.name, tone: 'default' });
      } catch (err: any) {
        toast({ title: '取消固定失败', description: err?.message, tone: 'error' });
      }
    },
    [reloadPinned, toast]
  );

  return (
    <GlobalAdd>
      <SidebarProvider defaultOpen={defaultOpen}>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <SidebarMenuWrapper>
              <BrandMark />
            </SidebarMenuWrapper>
          </SidebarHeader>
          <SidebarContent>
            <NavMain items={navMain} />
            <NavProjects projects={pinnedProjects} onUnpin={unpin} />
          </SidebarContent>
          <SidebarFooter>
            <NavUser />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset>
          <AppHeader trigger={<SidebarTrigger className="-ml-1" />} />
          <main className="mobile-nav-pad flex flex-1 flex-col gap-4 px-3 pb-4 pt-1 md:px-6">
            <Outlet />
          </main>
        </SidebarInset>
        <MobileNav />
        <SyncPanel />
        <ScrollMemory />
        <Toaster />
      </SidebarProvider>
    </GlobalAdd>
  );
}

function SidebarMenuWrapper({ children }: { children: React.ReactNode }) {
  return <div className="group-data-[collapsible=icon]:px-0">{children}</div>;
}

function BrandMark() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate('/today')}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center"
      title="副业工作台"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
        台
      </span>
      <span className="grid min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
        <span className="truncate text-sm font-semibold">副业工作台</span>
        <span className="truncate text-xs text-muted-foreground">个人工作台</span>
      </span>
    </button>
  );
}
